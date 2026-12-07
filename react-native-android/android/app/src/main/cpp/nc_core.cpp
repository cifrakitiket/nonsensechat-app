#include <jni.h>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

namespace {

inline int8_t b64Val(unsigned char c) {
    if (c >= 'A' && c <= 'Z') return static_cast<int8_t>(c - 'A');
    if (c >= 'a' && c <= 'z') return static_cast<int8_t>(c - 'a' + 26);
    if (c >= '0' && c <= '9') return static_cast<int8_t>(c - '0' + 52);
    if (c == '+' || c == '-') return 62;
    if (c == '/' || c == '_') return 63;
    return -1;
}

uint32_t nextUtf8Codepoint(const unsigned char* s, size_t len, size_t& i) {
    unsigned char c0 = s[i];
    if (c0 < 0x80) {
        i += 1;
        return c0;
    }
    if ((c0 & 0xE0) == 0xC0 && i + 1 < len) {
        uint32_t cp = ((c0 & 0x1F) << 6) | (s[i + 1] & 0x3F);
        i += 2;
        return cp;
    }
    if ((c0 & 0xF0) == 0xE0 && i + 2 < len) {
        uint32_t cp = ((c0 & 0x0F) << 12) | ((s[i + 1] & 0x3F) << 6) | (s[i + 2] & 0x3F);
        i += 3;
        return cp;
    }
    if ((c0 & 0xF8) == 0xF0 && i + 3 < len) {
        uint32_t cp = ((c0 & 0x07) << 18) | ((s[i + 1] & 0x3F) << 12) |
                      ((s[i + 2] & 0x3F) << 6) | (s[i + 3] & 0x3F);
        i += 4;
        return cp;
    }
    i += 1;
    return c0;
}

uint32_t foldCodepoint(uint32_t cp) {
    if (cp >= 'A' && cp <= 'Z') return cp + 32;
    // Cyrillic А (0x0410) .. Я (0x042F) -> а (0x0430) .. я (0x044F)
    if (cp >= 0x0410 && cp <= 0x042F) return cp + 0x20;
    // Ё (0x0401) -> е (0x0435) for forgiving search, or ё (0x0451)
    if (cp == 0x0401 || cp == 0x0451) return 0x0435;
    return cp;
}

std::vector<uint32_t> normalizeUtf8(const char* str, size_t len) {
    std::vector<uint32_t> out;
    out.reserve(len);
    size_t i = 0;
    while (i < len) {
        out.push_back(foldCodepoint(nextUtf8Codepoint(reinterpret_cast<const unsigned char*>(str), len, i)));
    }
    return out;
}

uint32_t enToRuChar(uint32_t cp) {
    switch (cp) {
        case 'q': return 0x0439; // й
        case 'w': return 0x0446; // ц
        case 'e': return 0x0443; // у
        case 'r': return 0x043A; // к
        case 't': return 0x0435; // е
        case 'y': return 0x043D; // н
        case 'u': return 0x0433; // г
        case 'i': return 0x0448; // ш
        case 'o': return 0x0449; // щ
        case 'p': return 0x0437; // з
        case '[': return 0x0445; // х
        case ']': return 0x044A; // ъ
        case 'a': return 0x0444; // ф
        case 's': return 0x044B; // ы
        case 'd': return 0x0432; // в
        case 'f': return 0x0430; // а
        case 'g': return 0x043F; // п
        case 'h': return 0x0440; // р
        case 'j': return 0x043E; // о
        case 'k': return 0x043B; // л
        case 'l': return 0x0434; // д
        case ';': return 0x0436; // ж
        case '\'': return 0x044D; // э
        case 'z': return 0x044F; // я
        case 'x': return 0x0447; // ч
        case 'c': return 0x0441; // с
        case 'v': return 0x043C; // м
        case 'b': return 0x0438; // и
        case 'n': return 0x0442; // т
        case 'm': return 0x044C; // ь
        case ',': return 0x0431; // б
        case '.': return 0x044E; // ю
        case '`': return 0x0435; // ё->е
        default: return cp;
    }
}

uint32_t ruToEnChar(uint32_t cp) {
    switch (cp) {
        case 0x0439: return 'q';
        case 0x0446: return 'w';
        case 0x0443: return 'e';
        case 0x043A: return 'r';
        case 0x0435: return 't';
        case 0x043D: return 'y';
        case 0x0433: return 'u';
        case 0x0448: return 'i';
        case 0x0449: return 'o';
        case 0x0437: return 'p';
        case 0x0445: return '[';
        case 0x044A: return ']';
        case 0x0444: return 'a';
        case 0x044B: return 's';
        case 0x0432: return 'd';
        case 0x0430: return 'f';
        case 0x043F: return 'g';
        case 0x0440: return 'h';
        case 0x043E: return 'j';
        case 0x043B: return 'k';
        case 0x0434: return 'l';
        case 0x0436: return ';';
        case 0x044D: return '\'';
        case 0x044F: return 'z';
        case 0x0447: return 'x';
        case 0x0441: return 'c';
        case 0x043C: return 'v';
        case 0x0438: return 'b';
        case 0x0442: return 'n';
        case 0x044C: return 'm';
        case 0x0431: return ',';
        case 0x044E: return '.';
        case 0x0451: return 't';
        default: return cp;
    }
}

bool containsSeq(const std::vector<uint32_t>& hay, const std::vector<uint32_t>& ndl) {
    if (ndl.empty()) return true;
    if (hay.size() < ndl.size()) return false;
    const size_t limit = hay.size() - ndl.size();
    for (size_t i = 0; i <= limit; ++i) {
        bool match = true;
        for (size_t j = 0; j < ndl.size(); ++j) {
            if (hay[i + j] != ndl[j]) {
                match = false;
                break;
            }
        }
        if (match) return true;
    }
    return false;
}

} // namespace

extern "C" {

JNIEXPORT jboolean JNICALL
Java_com_nonsensechat_rn_NativeCore_nativeDecodeDataUrlToFile(
    JNIEnv* env,
    jobject /* this */,
    jstring dataUrlJ,
    jstring outPathJ
) {
    if (!dataUrlJ || !outPathJ) return JNI_FALSE;
    const char* dataUrl = env->GetStringUTFChars(dataUrlJ, nullptr);
    const char* outPath = env->GetStringUTFChars(outPathJ, nullptr);
    if (!dataUrl || !outPath) {
        if (dataUrl) env->ReleaseStringUTFChars(dataUrlJ, dataUrl);
        if (outPath) env->ReleaseStringUTFChars(outPathJ, outPath);
        return JNI_FALSE;
    }

    const char* comma = std::strchr(dataUrl, ',');
    const char* p = comma ? (comma + 1) : dataUrl;

    FILE* fp = std::fopen(outPath, "wb");
    if (!fp) {
        env->ReleaseStringUTFChars(dataUrlJ, dataUrl);
        env->ReleaseStringUTFChars(outPathJ, outPath);
        return JNI_FALSE;
    }

    // 32 KB stack buffer for zero-heap streaming Base64 decode
    constexpr size_t kBufCap = 32768;
    uint8_t outBuf[kBufCap];
    size_t outPos = 0;
    size_t totalWritten = 0;

    uint32_t accum = 0;
    int bits = 0;
    bool writeOk = true;

    for (; *p != '\0'; ++p) {
        unsigned char ch = static_cast<unsigned char>(*p);
        if (ch == '=') break;
        int8_t v = b64Val(ch);
        if (v < 0) continue; // skip whitespace/newlines

        accum = (accum << 6) | static_cast<uint32_t>(v);
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            outBuf[outPos++] = static_cast<uint8_t>((accum >> bits) & 0xFF);
            if (outPos == kBufCap) {
                if (std::fwrite(outBuf, 1, outPos, fp) != outPos) {
                    writeOk = false;
                    break;
                }
                totalWritten += outPos;
                outPos = 0;
            }
        }
    }

    if (writeOk && outPos > 0) {
        if (std::fwrite(outBuf, 1, outPos, fp) != outPos) {
            writeOk = false;
        } else {
            totalWritten += outPos;
        }
    }

    std::fclose(fp);
    env->ReleaseStringUTFChars(dataUrlJ, dataUrl);
    env->ReleaseStringUTFChars(outPathJ, outPath);

    return (writeOk && totalWritten > 0) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_com_nonsensechat_rn_NativeCore_nativeFastSearchMatch(
    JNIEnv* env,
    jobject /* this */,
    jstring haystackJ,
    jstring needleJ
) {
    if (!needleJ) return JNI_TRUE;
    if (!haystackJ) return JNI_FALSE;

    const char* hayChars = env->GetStringUTFChars(haystackJ, nullptr);
    const char* ndlChars = env->GetStringUTFChars(needleJ, nullptr);
    if (!hayChars || !ndlChars) {
        if (hayChars) env->ReleaseStringUTFChars(haystackJ, hayChars);
        if (ndlChars) env->ReleaseStringUTFChars(needleJ, ndlChars);
        return JNI_FALSE;
    }

    const size_t ndlLen = std::strlen(ndlChars);
    if (ndlLen == 0) {
        env->ReleaseStringUTFChars(haystackJ, hayChars);
        env->ReleaseStringUTFChars(needleJ, ndlChars);
        return JNI_TRUE;
    }

    const size_t hayLen = std::strlen(hayChars);
    auto hay = normalizeUtf8(hayChars, hayLen);
    auto ndl = normalizeUtf8(ndlChars, ndlLen);

    env->ReleaseStringUTFChars(haystackJ, hayChars);
    env->ReleaseStringUTFChars(needleJ, ndlChars);

    if (containsSeq(hay, ndl)) return JNI_TRUE;

    std::vector<uint32_t> ndlRu;
    ndlRu.reserve(ndl.size());
    std::vector<uint32_t> ndlEn;
    ndlEn.reserve(ndl.size());
    for (uint32_t cp : ndl) {
        ndlRu.push_back(enToRuChar(cp));
        ndlEn.push_back(ruToEnChar(cp));
    }

    if (containsSeq(hay, ndlRu) || containsSeq(hay, ndlEn)) return JNI_TRUE;
    return JNI_FALSE;
}

JNIEXPORT jintArray JNICALL
Java_com_nonsensechat_rn_NativeCore_nativeWaveformBars(
    JNIEnv* env,
    jobject /* this */,
    jstring seedJ,
    jint count
) {
    const int n = (count < 1) ? 1 : (count > 64 ? 64 : count);
    uint64_t h = 14695981039346656037ULL;
    if (seedJ) {
        const char* s = env->GetStringUTFChars(seedJ, nullptr);
        if (s) {
            for (const unsigned char* p = reinterpret_cast<const unsigned char*>(s); *p; ++p) {
                h ^= *p;
                h *= 1099511628211ULL;
            }
            env->ReleaseStringUTFChars(seedJ, s);
        }
    }
    if (h == 0) h = 0x9E3779B97F4A7C15ULL;

    jint bars[64];
    for (int i = 0; i < n; ++i) {
        h ^= h >> 12;
        h ^= h << 25;
        h ^= h >> 27;
        uint64_t r = h * 0x2545F4914F6CDD1DULL;
        bars[i] = 20 + static_cast<jint>((r >> 32) % 76);
    }

    jintArray arr = env->NewIntArray(n);
    if (arr) {
        env->SetIntArrayRegion(arr, 0, n, bars);
    }
    return arr;
}

} // extern "C"
