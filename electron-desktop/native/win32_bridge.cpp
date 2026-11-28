// NonsenseChat Desktop — C++17 Native Windows Integration Bridge
// Adapted patterns from Telegram Desktop (platform/win):
//   1. ScreenGuard fallback (WDA_EXCLUDEFROMCAPTURE -> WDA_MONITOR) + multi-HWND support
//   2. Windows 10/11 Focus Assist (NtQueryWnfStateData) + SHQueryUserNotificationState
//   3. WTS session lock/unlock (Win+L), WM_POWERBROADCAST debounce, Taskbar dark/light monitor
//   4. OS-build-aware DWM dark/corners/border (19 vs 20), FlashWindowEx, thread-safe RegisterHotKey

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
#ifndef WDA_MONITOR
#define WDA_MONITOR 0x00000001
#endif
#ifndef WDA_EXCLUDEFROMCAPTURE
#define WDA_EXCLUDEFROMCAPTURE 0x00000011
#endif

#ifndef DWMWA_USE_IMMERSIVE_DARK_MODE_PRE20H1
#define DWMWA_USE_IMMERSIVE_DARK_MODE_PRE20H1 19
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

#ifndef NOTIFY_FOR_THIS_SESSION
#define NOTIFY_FOR_THIS_SESSION 0
#endif
#ifndef WM_WTSSESSION_CHANGE
#define WM_WTSSESSION_CHANGE 0x02B1
#endif
#ifndef WTS_SESSION_LOGON
#define WTS_SESSION_LOGON 0x5
#endif
#ifndef WTS_SESSION_LOGOFF
#define WTS_SESSION_LOGOFF 0x6
#endif
#ifndef WTS_SESSION_LOCK
#define WTS_SESSION_LOCK 0x7
#endif
#ifndef WTS_SESSION_UNLOCK
#define WTS_SESSION_UNLOCK 0x8
#endif

#ifndef PBT_APMSUSPEND
#define PBT_APMSUSPEND 0x0004
#endif
#ifndef PBT_APMRESUMESUSPEND
#define PBT_APMRESUMESUSPEND 0x0007
#endif
#ifndef PBT_APMRESUMEAUTOMATIC
#define PBT_APMRESUMEAUTOMATIC 0x0012
#endif

namespace {

using FnSetWindowDisplayAffinity = BOOL(WINAPI*)(HWND, DWORD);
using FnDwmSetWindowAttribute = HRESULT(WINAPI*)(HWND, DWORD, LPCVOID, DWORD);
using FnSHQueryUserNotificationState = HRESULT(WINAPI*)(int*);
using FnWTSRegisterSessionNotification = BOOL(WINAPI*)(HWND, DWORD);
using FnWTSUnRegisterSessionNotification = BOOL(WINAPI*)(HWND);

struct RtlOsVersionInfoW {
    ULONG dwOSVersionInfoSize;
    ULONG dwMajorVersion;
    ULONG dwMinorVersion;
    ULONG dwBuildNumber;
    ULONG dwPlatformId;
    WCHAR szCSDVersion[128];
};
using FnRtlGetVersion = LONG(WINAPI*)(RtlOsVersionInfoW*);

struct WnfStateName {
    ULONG Data[2];
};
using FnNtQueryWnfStateData = LONG(WINAPI*)(const WnfStateName*, const void*, const void*, ULONG*, void*, ULONG*);

FnSetWindowDisplayAffinity pSetWindowDisplayAffinity = nullptr;
FnDwmSetWindowAttribute pDwmSetWindowAttribute = nullptr;
FnSHQueryUserNotificationState pSHQueryUserNotificationState = nullptr;
FnWTSRegisterSessionNotification pWTSRegisterSessionNotification = nullptr;
FnWTSUnRegisterSessionNotification pWTSUnRegisterSessionNotification = nullptr;
FnRtlGetVersion pRtlGetVersion = nullptr;
FnNtQueryWnfStateData pNtQueryWnfStateData = nullptr;

std::mutex g_outMutex;
std::mutex g_hotkeyLabelMutex;
std::atomic<bool> g_running{true};
std::atomic<int> g_afkThresholdSec{300};
std::atomic<bool> g_lastAfk{false};
std::atomic<bool> g_lastDnd{false};
std::atomic<int> g_lastQuns{-1};
std::atomic<int> g_lastFocusAssist{-1};
std::atomic<bool> g_lastDarkTaskbar{true};
std::atomic<DWORD> g_winBuild{22000};
std::atomic<HWND> g_msgHwnd{nullptr};
std::atomic<UINT> g_hotkeyMods{MOD_CONTROL | MOD_ALT | MOD_NOREPEAT};
std::atomic<UINT> g_hotkeyVk{'N'};
std::string g_hotkeyLabel = "Ctrl+Alt+N";

constexpr UINT_PTR kPollTimerId = 101;
constexpr UINT_PTR kPowerDebounceTimerId = 102;
constexpr int kHotkeyToggleId = 1;
constexpr UINT WM_APP_SET_HOTKEY = WM_APP + 1;
constexpr UINT kPowerDebounceMs = 1500;

std::atomic<int> g_pendingPowerState{0}; // 1 = suspend, 2 = resume

struct HotkeyApplyRequest {
    UINT mods;
    UINT vk;
    bool ok;
};

bool readDarkTaskbarValue() {
    HKEY key = nullptr;
    const wchar_t* path = L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";
    if (RegOpenKeyExW(HKEY_CURRENT_USER, path, 0, KEY_READ, &key) != ERROR_SUCCESS) {
        return true;
    }
    DWORD value = 0, type = 0, size = sizeof(value);
    LSTATUS st = RegQueryValueExW(key, L"SystemUsesLightTheme", nullptr, &type, reinterpret_cast<LPBYTE>(&value), &size);
    RegCloseKey(key);
    if (st != ERROR_SUCCESS) return true;
    return value == 0;
}

int queryFocusAssistProfile() {
    // WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED: 0 = Off, 1 = Priority only, 2 = Alarms only
    if (pNtQueryWnfStateData) {
        static constexpr WnfStateName kQuietHoursState = { { 0xA3BF1C75U, 0x0D83063EU } };
        ULONG changeStamp = 0;
        ULONG buf = 0;
        ULONG size = sizeof(buf);
        if (pNtQueryWnfStateData(&kQuietHoursState, nullptr, nullptr, &changeStamp, &buf, &size) == 0 && size >= sizeof(ULONG)) {
            if (buf == 1 || buf == 2) return static_cast<int>(buf);
            if (buf == 0) return 0;
        }
    }
    // Legacy Windows 10 quiet hours registry fallback (< build 17134)
    if (g_winBuild.load() < 17134) {
        HKEY key = nullptr;
        if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings", 0, KEY_READ, &key) == ERROR_SUCCESS) {
            DWORD val = 1, type = 0, sz = sizeof(val);
            LSTATUS st = RegQueryValueExW(key, L"NOC_GLOBAL_SETTING_TOASTS_ENABLED", nullptr, &type, reinterpret_cast<LPBYTE>(&val), &sz);
            RegCloseKey(key);
            if (st == ERROR_SUCCESS && val == 0) return 1;
        }
    }
    return 0;
}

template <typename Fn>
Fn loadProc(HMODULE mod, const char* name) {
    return reinterpret_cast<Fn>(reinterpret_cast<void*>(GetProcAddress(mod, name)));
}

void initDynamicWinApis() {
    if (HMODULE user32 = GetModuleHandleW(L"user32.dll")) {
        pSetWindowDisplayAffinity = loadProc<FnSetWindowDisplayAffinity>(user32, "SetWindowDisplayAffinity");
    }
    if (HMODULE dwm = LoadLibraryW(L"dwmapi.dll")) {
        pDwmSetWindowAttribute = loadProc<FnDwmSetWindowAttribute>(dwm, "DwmSetWindowAttribute");
    }
    if (HMODULE shell32 = LoadLibraryW(L"shell32.dll")) {
        pSHQueryUserNotificationState = loadProc<FnSHQueryUserNotificationState>(shell32, "SHQueryUserNotificationState");
    }
    if (HMODULE wts = LoadLibraryW(L"wtsapi32.dll")) {
        pWTSRegisterSessionNotification = loadProc<FnWTSRegisterSessionNotification>(wts, "WTSRegisterSessionNotification");
        pWTSUnRegisterSessionNotification = loadProc<FnWTSUnRegisterSessionNotification>(wts, "WTSUnRegisterSessionNotification");
    }
    if (HMODULE ntdll = GetModuleHandleW(L"ntdll.dll")) {
        pRtlGetVersion = loadProc<FnRtlGetVersion>(ntdll, "RtlGetVersion");
        pNtQueryWnfStateData = loadProc<FnNtQueryWnfStateData>(ntdll, "NtQueryWnfStateData");
        if (pRtlGetVersion) {
            RtlOsVersionInfoW osvi{};
            osvi.dwOSVersionInfoSize = sizeof(osvi);
            if (pRtlGetVersion(&osvi) == 0 && osvi.dwBuildNumber > 0) {
                g_winBuild.store(osvi.dwBuildNumber);
            }
        }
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

int queryNotificationState(bool& busy, int& focusAssistOut) {
    busy = false;
    int state = 5; // QUNS_ACCEPTS_NOTIFICATIONS
    if (pSHQueryUserNotificationState) {
        if (SUCCEEDED(pSHQueryUserNotificationState(&state))) {
            // 2 = QUNS_BUSY, 3 = QUNS_RUNNING_D3D_FULL_SCREEN, 4 = QUNS_PRESENTATION_MODE, 7 = QUNS_QUIET_TIME
            busy = (state == 2 || state == 3 || state == 4 || state == 7);
        }
    }
    focusAssistOut = queryFocusAssistProfile();
    if (focusAssistOut > 0) {
        busy = true;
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
        std::string lbl;
        {
            std::lock_guard<std::mutex> lk(g_hotkeyLabelMutex);
            lbl = g_hotkeyLabel;
        }
        emitJsonLine("{\"event\":\"hotkey\",\"hotkey\":\"" + lbl + "\",\"action\":\"toggle_window\"}");
        return 0;
    }
    if (msg == WM_APP_SET_HOTKEY) {
        auto* req = reinterpret_cast<HotkeyApplyRequest*>(lParam);
        if (req) {
            UnregisterHotKey(hwnd, kHotkeyToggleId);
            BOOL ok = RegisterHotKey(hwnd, kHotkeyToggleId, req->mods | MOD_NOREPEAT, req->vk);
            if (!ok) {
                // Restore previous hotkey if new binding failed
                RegisterHotKey(hwnd, kHotkeyToggleId, g_hotkeyMods.load() | MOD_NOREPEAT, g_hotkeyVk.load());
                req->ok = false;
            } else {
                g_hotkeyMods.store(req->mods | MOD_NOREPEAT);
                g_hotkeyVk.store(req->vk);
                req->ok = true;
            }
        }
        return 0;
    }
    if (msg == WM_WTSSESSION_CHANGE) {
        if (wParam == WTS_SESSION_LOCK || wParam == WTS_SESSION_LOGOFF) {
            std::ostringstream oss;
            oss << "{\"event\":\"session\",\"locked\":true,\"reason\":" << static_cast<unsigned long>(wParam) << "}";
            emitJsonLine(oss.str());
        } else if (wParam == WTS_SESSION_UNLOCK || wParam == WTS_SESSION_LOGON) {
            std::ostringstream oss;
            oss << "{\"event\":\"session\",\"locked\":false,\"reason\":" << static_cast<unsigned long>(wParam) << "}";
            emitJsonLine(oss.str());
        }
        return 0;
    }
    if (msg == WM_POWERBROADCAST) {
        if (wParam == PBT_APMSUSPEND) {
            g_pendingPowerState.store(1);
            SetTimer(hwnd, kPowerDebounceTimerId, kPowerDebounceMs, nullptr);
        } else if (wParam == PBT_APMRESUMESUSPEND || wParam == PBT_APMRESUMEAUTOMATIC) {
            g_pendingPowerState.store(2);
            SetTimer(hwnd, kPowerDebounceTimerId, kPowerDebounceMs, nullptr);
        }
        return TRUE;
    }
    if (msg == WM_SETTINGCHANGE) {
        bool darkTaskbar = readDarkTaskbarValue();
        if (darkTaskbar != g_lastDarkTaskbar.load()) {
            g_lastDarkTaskbar.store(darkTaskbar);
            emitJsonLine(std::string("{\"event\":\"taskbar_theme\",\"darkTaskbar\":") + (darkTaskbar ? "true" : "false") + "}");
        }
        return 0;
    }
    if (msg == WM_TIMER && wParam == kPowerDebounceTimerId) {
        KillTimer(hwnd, kPowerDebounceTimerId);
        int st = g_pendingPowerState.exchange(0);
        if (st == 1) {
            emitJsonLine("{\"event\":\"power\",\"state\":\"suspend\"}");
        } else if (st == 2) {
            emitJsonLine("{\"event\":\"power\",\"state\":\"resume\"}");
        }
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
        int focusAssist = 0;
        int qState = queryNotificationState(busy, focusAssist);
        if (busy != g_lastDnd.load() || qState != g_lastQuns.load() || focusAssist != g_lastFocusAssist.load()) {
            g_lastDnd.store(busy);
            g_lastQuns.store(qState);
            g_lastFocusAssist.store(focusAssist);
            std::ostringstream oss;
            oss << "{\"event\":\"dnd\",\"busy\":" << (busy ? "true" : "false")
                << ",\"state\":" << qState
                << ",\"focusAssist\":" << focusAssist << "}";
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

    // Non-HWND_MESSAGE top-level hidden tool window ensures WM_WTSSESSION_CHANGE, WM_POWERBROADCAST & WM_SETTINGCHANGE arrive reliably
    HWND hwnd = CreateWindowExW(
        WS_EX_TOOLWINDOW,
        wc.lpszClassName,
        L"NonsenseChatNativeHelper",
        WS_POPUP,
        0, 0, 0, 0,
        nullptr,
        nullptr,
        wc.hInstance,
        nullptr);

    g_msgHwnd.store(hwnd);
    bool hkOk = false;
    bool wtsOk = false;
    if (hwnd) {
        hkOk = RegisterHotKey(hwnd, kHotkeyToggleId, g_hotkeyMods.load(), g_hotkeyVk.load()) != FALSE;
        if (pWTSRegisterSessionNotification) {
            wtsOk = pWTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) != FALSE;
        }
        SetTimer(hwnd, kPollTimerId, 2000, nullptr);
    }

    bool busy = false;
    int focusAssist = 0;
    int qState = queryNotificationState(busy, focusAssist);
    bool darkTaskbar = readDarkTaskbarValue();
    g_lastDnd.store(busy);
    g_lastQuns.store(qState);
    g_lastFocusAssist.store(focusAssist);
    g_lastDarkTaskbar.store(darkTaskbar);

    std::ostringstream readyOss;
    readyOss << "{\"event\":\"ready\",\"compiler\":\"C++17 MinGW Win32\""
             << ",\"winBuild\":" << g_winBuild.load()
             << ",\"hotkeyRegistered\":" << (hkOk ? "true" : "false")
             << ",\"wtsSessionHook\":" << (wtsOk ? "true" : "false")
             << ",\"screenW\":" << GetSystemMetrics(SM_CXSCREEN)
             << ",\"screenH\":" << GetSystemMetrics(SM_CYSCREEN)
             << ",\"dndState\":" << qState
             << ",\"focusAssist\":" << focusAssist
             << ",\"darkTaskbar\":" << (darkTaskbar ? "true" : "false") << "}";
    emitJsonLine(readyOss.str());

    MSG msg{};
    while (g_running.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    if (hwnd) {
        KillTimer(hwnd, kPollTimerId);
        KillTimer(hwnd, kPowerDebounceTimerId);
        UnregisterHotKey(hwnd, kHotkeyToggleId);
        if (pWTSUnRegisterSessionNotification) {
            pWTSUnRegisterSessionNotification(hwnd);
        }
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
        int focusAssist = 0;
        int qState = queryNotificationState(busy, focusAssist);
        bool darkTaskbar = readDarkTaskbarValue();
        std::string lbl;
        {
            std::lock_guard<std::mutex> lk(g_hotkeyLabelMutex);
            lbl = g_hotkeyLabel;
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":true,\"result\":{"
            << "\"engine\":\"C++17 Win32 Helper\","
            << "\"pid\":" << GetCurrentProcessId() << ","
            << "\"winBuild\":" << g_winBuild.load() << ","
            << "\"idleSec\":" << idleSec << ","
            << "\"isAfk\":" << (idleSec >= static_cast<uint32_t>(g_afkThresholdSec.load()) ? "true" : "false") << ","
            << "\"dndBusy\":" << (busy ? "true" : "false") << ","
            << "\"qunsState\":" << qState << ","
            << "\"focusAssist\":" << focusAssist << ","
            << "\"darkTaskbar\":" << (darkTaskbar ? "true" : "false") << ","
            << "\"hotkey\":\"" << lbl << "\","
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
        std::string mode = "none";
        if (target && IsWindow(target) && pSetWindowDisplayAffinity) {
            if (!enabled) {
                success = pSetWindowDisplayAffinity(target, WDA_NONE) != FALSE;
                mode = "none";
            } else if (pSetWindowDisplayAffinity(target, WDA_EXCLUDEFROMCAPTURE) != FALSE) {
                success = true;
                mode = "exclude";
            } else if (pSetWindowDisplayAffinity(target, WDA_MONITOR) != FALSE) {
                success = true;
                mode = "monitor";
            }
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":" << (success ? "true" : "false")
            << ",\"result\":{\"protected\":" << ((success && enabled) ? "true" : "false")
            << ",\"mode\":\"" << mode << "\"}}";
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
            DWORD build = g_winBuild.load();
            if (build >= 17763) {
                BOOL darkVal = dark ? TRUE : FALSE;
                DWORD attr = (build >= 18985) ? DWMWA_USE_IMMERSIVE_DARK_MODE : DWMWA_USE_IMMERSIVE_DARK_MODE_PRE20H1;
                pDwmSetWindowAttribute(target, attr, &darkVal, sizeof(darkVal));
            }
            if (build >= 22000) {
                DWORD cornerPref = 2; // DWMWCP_ROUND
                pDwmSetWindowAttribute(target, DWMWA_WINDOW_CORNER_PREFERENCE, &cornerPref, sizeof(cornerPref));
                if (!borderHex.empty()) {
                    COLORREF borderRef = parseHexColorRef(borderHex, RGB(96, 165, 250));
                    pDwmSetWindowAttribute(target, DWMWA_BORDER_COLOR, &borderRef, sizeof(borderRef));
                }
            }
            success = true;
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":" << (success ? "true" : "false") << ",\"result\":{}}";
        emitJsonLine(oss.str());
        return;
    }

    if (method == "set_hotkey") {
        UINT mods = static_cast<UINT>(jsonGetUint64(line, "mods", MOD_CONTROL | MOD_ALT));
        UINT vk = static_cast<UINT>(jsonGetUint64(line, "vk", 'N'));
        std::string label = jsonGetStr(line, "label");
        if (label.empty()) label = "Custom";
        HWND h = g_msgHwnd.load();
        bool ok = false;
        if (h) {
            HotkeyApplyRequest req{mods, vk, false};
            SendMessageW(h, WM_APP_SET_HOTKEY, 0, reinterpret_cast<LPARAM>(&req));
            ok = req.ok;
            if (ok) {
                std::lock_guard<std::mutex> lk(g_hotkeyLabelMutex);
                g_hotkeyLabel = label;
            }
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":" << (ok ? "true" : "false")
            << ",\"result\":{\"hotkey\":\"" << label << "\",\"registered\":" << (ok ? "true" : "false") << "}"
            << (ok ? "" : ",\"error\":\"Комбинация уже занята другим приложением\"") << "}";
        emitJsonLine(oss.str());
        return;
    }

    if (method == "flash_window") {
        uint64_t hwndNum = jsonGetUint64(line, "hwnd", 0);
        bool flash = jsonGetBool(line, "flash", true);
        UINT count = static_cast<UINT>(jsonGetUint64(line, "count", 3));
        HWND target = reinterpret_cast<HWND>(static_cast<uintptr_t>(hwndNum));
        bool ok = false;
        if (target && IsWindow(target)) {
            FLASHWINFO fi{};
            fi.cbSize = sizeof(fi);
            fi.hwnd = target;
            fi.dwFlags = flash ? (FLASHW_ALL | FLASHW_TIMERNOFG) : FLASHW_STOP;
            fi.uCount = flash ? count : 0;
            fi.dwTimeout = 0;
            ok = FlashWindowEx(&fi) != FALSE;
        }
        std::ostringstream oss;
        oss << "{\"id\":\"" << id << "\",\"ok\":true,\"result\":{\"flashing\":" << (ok ? "true" : "false") << "}}";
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
