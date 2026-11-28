// NonsenseChat Desktop — C++17 Native Windows Integration Bridge
// Handles global hotkeys (Ctrl+Alt+N), OS AFK detection (GetLastInputInfo),
// fullscreen DND/game detection (SHQueryUserNotificationState),
// hardware screen-capture protection (SetWindowDisplayAffinity), and Win11 DWM chrome.

#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <shellapi.h>
#include <dwmapi.h>

#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>

#ifndef MOD_NOREPEAT
#define MOD_NOREPEAT 0x4000
#endif

#ifndef WDA_NONE
#define WDA_NONE 0x00000000
#endif
#ifndef WDA_EXCLUDEFROMCAPTURE
#define WDA_EXCLUDEFROMCAPTURE 0x00000011
#endif

#ifndef DWMWA_USE_IMMERSIVE_DARK_MODE
#define DWMWA_USE_IMMERSIVE_DARK_MODE 20
#endif
#ifndef DWMWA_WINDOW_CORNER_PREFERENCE
#define DWMWA_WINDOW_CORNER_PREFERENCE 33
#endif
#ifndef DWMWA_BORDER_COLOR
#define DWMWA_BORDER_COLOR 34
#endif

namespace {

using FnSetWindowDisplayAffinity = BOOL(WINAPI*)(HWND, DWORD);
using FnDwmSetWindowAttribute = HRESULT(WINAPI*)(HWND, DWORD, LPCVOID, DWORD);
using FnSHQueryUserNotificationState = HRESULT(WINAPI*)(int*);

FnSetWindowDisplayAffinity pSetWindowDisplayAffinity = nullptr;
FnDwmSetWindowAttribute pDwmSetWindowAttribute = nullptr;
FnSHQueryUserNotificationState pSHQueryUserNotificationState = nullptr;

std::mutex g_outMutex;
std::atomic<bool> g_running{true};
std::atomic<int> g_afkThresholdSec{300};
std::atomic<bool> g_lastAfk{false};
std::atomic<bool> g_lastDnd{false};
std::atomic<int> g_lastQuns{-1};
std::atomic<HWND> g_msgHwnd{nullptr};
constexpr UINT_PTR kPollTimerId = 101;
constexpr int kHotkeyToggleId = 1;

void initDynamicWinApis() {
    if (HMODULE user32 = GetModuleHandleW(L"user32.dll")) {
        pSetWindowDisplayAffinity = reinterpret_cast<FnSetWindowDisplayAffinity>(
            GetProcAddress(user32, "SetWindowDisplayAffinity"));
    }
    if (HMODULE dwm = LoadLibraryW(L"dwmapi.dll")) {
        pDwmSetWindowAttribute = reinterpret_cast<FnDwmSetWindowAttribute>(
            GetProcAddress(dwm, "DwmSetWindowAttribute"));
    }
    if (HMODULE shell32 = LoadLibraryW(L"shell32.dll")) {
        pSHQueryUserNotificationState = reinterpret_cast<FnSHQueryUserNotificationState>(
            GetProcAddress(shell32, "SHQueryUserNotificationState"));
    }
}

void emitJsonLine(const std::string& json) {
    std::lock_guard<std::mutex> lock(g_outMutex);
    std::cout << json << "\n" << std::flush;
}

uint32_t getIdleSeconds() {
    LASTINPUTINFO lii{};
    lii.cbSize = sizeof(LASTINPUTINFO);
    if (!GetLastInputInfo(&lii)) return 0;
    DWORD nowTick = GetTickCount();
    DWORD diffMs = (nowTick >= lii.dwTime) ? (nowTick - lii.dwTime) : 0;
    return static_cast<uint32_t>(diffMs / 1000);
}

int queryNotificationState(bool& busy) {
    busy = false;
    int state = 5; // QUNS_ACCEPTS_NOTIFICATIONS
    if (pSHQueryUserNotificationState) {
        if (SUCCEEDED(pSHQueryUserNotificationState(&state))) {
            // 2 = QUNS_BUSY, 3 = QUNS_RUNNING_D3D_FULL_SCREEN, 4 = QUNS_PRESENTATION_MODE, 7 = QUNS_QUIET_TIME
            busy = (state == 2 || state == 3 || state == 4 || state == 7);
        }
    }
    return state;
}

std::string jsonGetStr(const std::string& line, const std::string& key) {
    std::string pat = "\"" + key + "\"";
    size_t pos = line.find(pat);
    if (pos == std::string::npos) return "";
    pos = line.find(':', pos + pat.size());
    if (pos == std::string::npos) return "";
    size_t q1 = line.find('"', pos + 1);
    if (q1 == std::string::npos) return "";
    size_t q2 = line.find('"', q1 + 1);
    if (q2 == std::string::npos) return "";
    return line.substr(q1 + 1, q2 - q1 - 1);
}

bool jsonGetBool(const std::string& line, const std::string& key, bool defVal = false) {
    std::string pat = "\"" + key + "\"";
    size_t pos = line.find(pat);
    if (pos == std::string::npos) return defVal;
    pos = line.find(':', pos + pat.size());
    if (pos == std::string::npos) return defVal;
    std::string tail = line.substr(pos + 1, 16);
    if (tail.find("true") != std::string::npos) return true;
    if (tail.find("false") != std::string::npos) return false;
    return defVal;
}

uint64_t jsonGetUint64(const std::string& line, const std::string& key, uint64_t defVal = 0) {
    std::string pat = "\"" + key + "\"";
    size_t pos = line.find(pat);
    if (pos == std::string::npos) return defVal;
    pos = line.find(':', pos + pat.size());
    if (pos == std::string::npos) return defVal;
    size_t start = line.find_first_of("0123456789", pos + 1);
    if (start == std::string::npos) return defVal;
    return std::strtoull(line.c_str() + start, nullptr, 10);
}

COLORREF parseHexColorRef(const std::string& hex, COLORREF fallback) {
    std::string clean = hex;
    if (!clean.empty() && clean[0] == '#') clean = clean.substr(1);
    if (clean.size() != 6) return fallback;
    unsigned int rgb = static_cast<unsigned int>(std::strtoul(clean.c_str(), nullptr, 16));
    BYTE r = static_cast<BYTE>((rgb >> 16) & 0xFF);
    BYTE g = static_cast<BYTE>((rgb >> 8) & 0xFF);
    BYTE b = static_cast<BYTE>(rgb & 0xFF);
    return RGB(r, g, b);
}

LRESULT CALLBACK HelperWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    if (msg == WM_HOTKEY && wParam == kHotkeyToggleId) {
        emitJsonLine("{\"event\":\"hotkey\",\"hotkey\":\"Ctrl+Alt+N\",\"action\":\"toggle_window\"}");
        return 0;
    }
    if (msg == WM_TIMER && wParam == kPollTimerId) {
        uint32_t idleSec = getIdleSeconds();
        bool isAfk = idleSec >= static_cast<uint32_t>(g_afkThresholdSec.load());
        if (isAfk != g_lastAfk.load()) {
            g_lastAfk.store(isAfk);
            std::ostringstream oss;
            oss << "{\"event\":\"idle\",\"idleSec\":" << idleSec
                << ",\"isAfk\":" << (isAfk ? "true" : "false") << "}";
            emitJsonLine(oss.str());
        }

        bool busy = false;
        int qState = queryNotificationState(busy);
        if (busy != g_lastDnd.load() || qState != g_lastQuns.load()) {
            g_lastDnd.store(busy);
            g_lastQuns.store(qState);
            std::ostringstream oss;
            oss << "{\"event\":\"dnd\",\"busy\":" << (busy ? "true" : "false")
                << ",\"state\":" << qState << "}";
            emitJsonLine(oss.str());
        }
        return 0;
    }
    if (msg == WM_DESTROY) {
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void runWin32MessageLoop() {
    WNDCLASSW wc{};
    wc.lpfnWndProc = HelperWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"NonsenseChatNativeHelperClass";
    RegisterClassW(&wc);

    HWND hwnd = CreateWindowExW(
        0,
        wc.lpszClassName,
        L"NonsenseChatNativeHelper",
        0,
        0, 0, 0, 0,
        HWND_MESSAGE,
        nullptr,
        wc.hInstance,
        nullptr);

    g_msgHwnd.store(hwnd);
    bool hkOk = false;
    if (hwnd) {
        hkOk = RegisterHotKey(hwnd, kHotkeyToggleId, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 'N') != FALSE;
        SetTimer(hwnd, kPollTimerId, 2000, nullptr);
    }

    bool busy = false;
    int qState = queryNotificationState(busy);
    g_lastDnd.store(busy);
    g_lastQuns.store(qState);

    std::ostringstream readyOss;
    readyOss << "{\"event\":\"ready\",\"compiler\":\"C++17 MinGW Win32\",\"hotkeyRegistered\":"
             << (hkOk ? "true" : "false")
             << ",\"screenW\":" << GetSystemMetrics(SM_CXSCREEN)
             << ",\"screenH\":" << GetSystemMetrics(SM_CYSCREEN)
             << ",\"dndState\":" << qState << "}";
    emitJsonLine(readyOss.str());

    MSG msg{};
    while (g_running.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    if (hwnd) {
        KillTimer(hwnd, kPollTimerId);
        UnregisterHotKey(hwnd, kHotkeyToggleId);
        DestroyWindow(hwnd);
    }
}

void handleCommandLine(const std::string& line) {
    if (line.empty()) return;
    std::string id = jsonGetStr(line, "id");
    std::string method = jsonGetStr(line, "method");

    if (method == "ping" || method == "status") {
        uint32_t idleSec = getIdleSeconds();
        bool busy = false;
        int qState = queryNotificationState(busy);
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":true,\"result\":{"
            << "\"engine\":\"C++17 Win32 Helper\","
            << "\"pid\":" << GetCurrentProcessId() << ","
            << "\"idleSec\":" << idleSec << ","
            << "\"isAfk\":" << (idleSec >= static_cast<uint32_t>(g_afkThresholdSec.load()) ? "true" : "false") << ","
            << "\"dndBusy\":" << (busy ? "true" : "false") << ","
            << "\"qunsState\":" << qState << ","
            << "\"screenW\":" << GetSystemMetrics(SM_CXSCREEN) << ","
            << "\"screenH\":" << GetSystemMetrics(SM_CYSCREEN) << ","
            << "\"captureProtectionApi\":" << (pSetWindowDisplayAffinity ? "true" : "false") << ","
            << "\"dwmApi\":" << (pDwmSetWindowAttribute ? "true" : "false")
            << "}}";
        emitJsonLine(oss.str());
        return;
    }

    if (method == "set_screen_protection") {
        uint64_t hwndNum = jsonGetUint64(line, "hwnd", 0);
        bool enabled = jsonGetBool(line, "enabled", false);
        HWND target = reinterpret_cast<HWND>(static_cast<uintptr_t>(hwndNum));
        bool success = false;
        if (target && IsWindow(target) && pSetWindowDisplayAffinity) {
            success = pSetWindowDisplayAffinity(target, enabled ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE) != FALSE;
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":" << (success ? "true" : "false")
            << ",\"result\":{\"protected\":" << (enabled ? "true" : "false") << "}}";
        emitJsonLine(oss.str());
        return;
    }

    if (method == "apply_dwm") {
        uint64_t hwndNum = jsonGetUint64(line, "hwnd", 0);
        bool dark = jsonGetBool(line, "dark", true);
        std::string borderHex = jsonGetStr(line, "borderColor");
        HWND target = reinterpret_cast<HWND>(static_cast<uintptr_t>(hwndNum));
        bool success = false;
        if (target && IsWindow(target) && pDwmSetWindowAttribute) {
            BOOL darkVal = dark ? TRUE : FALSE;
            pDwmSetWindowAttribute(target, DWMWA_USE_IMMERSIVE_DARK_MODE, &darkVal, sizeof(darkVal));
            DWORD cornerPref = 2; // DWMWCP_ROUND
            pDwmSetWindowAttribute(target, DWMWA_WINDOW_CORNER_PREFERENCE, &cornerPref, sizeof(cornerPref));
            if (!borderHex.empty()) {
                COLORREF borderRef = parseHexColorRef(borderHex, RGB(96, 165, 250));
                pDwmSetWindowAttribute(target, DWMWA_BORDER_COLOR, &borderRef, sizeof(borderRef));
            }
            success = true;
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":" << (success ? "true" : "false") << ",\"result\":{}}";
        emitJsonLine(oss.str());
        return;
    }

    if (method == "set_afk_threshold") {
        int sec = static_cast<int>(jsonGetUint64(line, "seconds", 300));
        if (sec < 15) sec = 15;
        g_afkThresholdSec.store(sec);
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":true,\"result\":{\"afkThresholdSec\":" << sec << "}}";
        emitJsonLine(oss.str());
        return;
    }

    if (method == "quit") {
        g_running.store(false);
        if (HWND h = g_msgHwnd.load()) {
            PostMessageW(h, WM_CLOSE, 0, 0);
        }
        emitJsonLine("{\"id\":\"" + id + "\",\"ok\":true,\"result\":{\"bye\":true}}");
        return;
    }

    emitJsonLine("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"unknown_method\"}");
}

} // namespace

int main() {
    initDynamicWinApis();
    std::thread winThread(runWin32MessageLoop);

    std::string line;
    while (g_running.load() && std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        handleCommandLine(line);
        if (!g_running.load()) break;
    }

    g_running.store(false);
    if (HWND h = g_msgHwnd.load()) {
        PostMessageW(h, WM_CLOSE, 0, 0);
    }
    if (winThread.joinable()) winThread.join();
    return 0;
}
