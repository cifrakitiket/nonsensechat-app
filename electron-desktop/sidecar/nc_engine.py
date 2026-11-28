"""
NonsenseChat Desktop — Python 3.14 Engine Sidecar
Adapted patterns from Telegram Desktop (storage/ & data/):
  1. SQLite FTS5 Search with RU<->EN layout switching, transliteration & bm25 ranking
  2. Debounced batched SQLite transactions (writeMapDelayed pattern) + LRU media/msg cache pruning
  3. High-Speed Pillow Media Optimizer + 24x24 tiny Gaussian-blurred inline thumbnails
  4. Streaming chunked AES-256-GCM encryption (NCVAULT_V2) with NCVAULT_V1 backward compatibility
"""

import atexit
import base64
import html
import io
import json
import os
import re
import sqlite3
import struct
import sys
import threading
import time
import traceback
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageGrab, ImageOps
    HAS_PILLOW = True
except Exception:
    HAS_PILLOW = False

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    HAS_CRYPTO = True
except Exception:
    HAS_CRYPTO = False


DATA_ROOT = os.environ.get(
    "NC_DATA_DIR",
    os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "NonsenseChat"),
)
CACHE_DIR = os.path.join(DATA_ROOT, "cache")
MEDIA_CACHE_DIR = os.path.join(CACHE_DIR, "media")
DB_PATH = os.path.join(CACHE_DIR, "nc_cache.db")

FLUSH_DEBOUNCE_SEC = 1.2
BATCH_FLUSH_THRESHOLD = 30
DEFAULT_MAX_MESSAGES = 12000
DEFAULT_MAX_MEDIA_BYTES = 150 * 1024 * 1024
NCVAULT_V2_MAGIC = b"NCV2"
CHUNK_SIZE_BYTES = 64 * 1024


def ensure_db() -> sqlite3.Connection:
    os.makedirs(CACHE_DIR, exist_ok=True)
    os.makedirs(MEDIA_CACHE_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA temp_store=MEMORY;")
    conn.execute("PRAGMA mmap_size=67108864;")
    conn.execute("PRAGMA cache_size=-16000;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS chats (
            id TEXT PRIMARY KEY,
            type TEXT,
            name TEXT,
            last_msg TEXT,
            last_msg_at INTEGER DEFAULT 0,
            raw_json TEXT
        );
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            author TEXT,
            uid TEXT,
            type TEXT,
            text TEXT,
            at_ms INTEGER DEFAULT 0,
            raw_json TEXT,
            PRIMARY KEY (chat_id, id)
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
            msg_id UNINDEXED,
            chat_id UNINDEXED,
            author,
            text,
            tokenize='unicode61'
        );
        CREATE INDEX IF NOT EXISTS idx_messages_chat_at ON messages(chat_id, at_ms DESC);
        CREATE TABLE IF NOT EXISTS media_cache (
            cache_key TEXT PRIMARY KEY,
            file_path TEXT NOT NULL,
            size_bytes INTEGER DEFAULT 0,
            last_access_ms INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_media_cache_lru ON media_cache(last_access_ms ASC);
        """
    )
    conn.commit()
    return conn


DB_CONN = ensure_db()
DB_LOCK = threading.Lock()
_pending_chats: Dict[str, Tuple[str, str, str, str, int, str]] = {}
_pending_msgs: Dict[Tuple[str, str], Tuple[str, str, str, str, str, str, int, str]] = {}
_flush_timer: Optional[threading.Timer] = None


def flush_pending_writes() -> Dict[str, int]:
    global _flush_timer
    with DB_LOCK:
        if _flush_timer is not None:
            _flush_timer.cancel()
            _flush_timer = None
        chats_batch = list(_pending_chats.values())
        msgs_batch = list(_pending_msgs.values())
        _pending_chats.clear()
        _pending_msgs.clear()

        if not chats_batch and not msgs_batch:
            return {"chats": 0, "messages": 0}

        cur = DB_CONN.cursor()
        if chats_batch:
            cur.executemany(
                """
                INSERT INTO chats(id, type, name, last_msg, last_msg_at, raw_json)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    type=excluded.type,
                    name=excluded.name,
                    last_msg=excluded.last_msg,
                    last_msg_at=excluded.last_msg_at,
                    raw_json=excluded.raw_json
                """,
                chats_batch,
            )

        if msgs_batch:
            cur.executemany(
                """
                INSERT INTO messages(id, chat_id, author, uid, type, text, at_ms, raw_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(chat_id, id) DO UPDATE SET
                    author=excluded.author,
                    type=excluded.type,
                    text=excluded.text,
                    at_ms=excluded.at_ms,
                    raw_json=excluded.raw_json
                """,
                msgs_batch,
            )
            cur.executemany(
                "DELETE FROM messages_fts WHERE chat_id=? AND msg_id=?",
                [(row[1], row[0]) for row in msgs_batch],
            )
            fts_rows = [(row[0], row[1], row[2], row[5]) for row in msgs_batch if row[5]]
            if fts_rows:
                cur.executemany(
                    "INSERT INTO messages_fts(msg_id, chat_id, author, text) VALUES (?, ?, ?, ?)",
                    fts_rows,
                )

        DB_CONN.commit()
        return {"chats": len(chats_batch), "messages": len(msgs_batch)}


def _schedule_flush() -> None:
    global _flush_timer
    with DB_LOCK:
        pending_count = len(_pending_chats) + len(_pending_msgs)
        if pending_count >= BATCH_FLUSH_THRESHOLD:
            # Release lock cleanly via zero-delay outside lock below
            need_immediate = True
        else:
            need_immediate = False
            if _flush_timer is not None:
                _flush_timer.cancel()
            _flush_timer = threading.Timer(FLUSH_DEBOUNCE_SEC, flush_pending_writes)
            _flush_timer.daemon = True
            _flush_timer.start()
    if need_immediate:
        flush_pending_writes()


atexit.register(flush_pending_writes)


def emit(obj: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def decode_data_url(data_url: str) -> bytes:
    if "," in data_url and data_url.startswith("data:"):
        _, b64 = data_url.split(",", 1)
        return base64.b64decode(b64)
    if os.path.exists(data_url):
        with open(data_url, "rb") as f:
            return f.read()
    return base64.b64decode(data_url)


def encode_data_url(raw: bytes, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")


def strip_html(raw: Optional[str]) -> str:
    if not raw:
        return ""
    txt = re.sub(r"<br\s*/?>", "\n", str(raw), flags=re.IGNORECASE)
    txt = re.sub(r"<[^>]+>", "", txt)
    return html.unescape(txt).strip()


# Telegram Desktop-inspired RU<->EN keyboard layout switch & transliteration
_EN_TO_RU = str.maketrans(
    "qwertyuiop[]asdfghjkl;'zxcvbnm,.`QWERTYUIOP{}ASDFGHJKL:\"ZXCVBNM<>~",
    "йцукенгшщзхъфывапролджэячсмитьбюёЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ",
)
_RU_TO_EN = str.maketrans(
    "йцукенгшщзхъфывапролджэячсмитьбюёЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ",
    "qwertyuiop[]asdfghjkl;'zxcvbnm,.`QWERTYUIOP{}ASDFGHJKL:\"ZXCVBNM<>~",
)
_TRANSLIT_EN_TO_RU = [
    ("shch", "щ"), ("sch", "щ"), ("yo", "ё"), ("zh", "ж"), ("kh", "х"),
    ("ts", "ц"), ("ch", "ч"), ("sh", "ш"), ("yu", "ю"), ("ya", "я"),
    ("ey", "ей"), ("iy", "ий"), ("a", "а"), ("b", "б"), ("v", "в"),
    ("g", "г"), ("d", "д"), ("e", "е"), ("z", "з"), ("i", "и"),
    ("y", "й"), ("k", "к"), ("l", "л"), ("m", "м"), ("n", "н"),
    ("o", "о"), ("p", "п"), ("r", "р"), ("s", "с"), ("t", "т"),
    ("u", "у"), ("f", "ф"), ("h", "х"), ("c", "к"),
]
_TRANSLIT_RU_TO_EN = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}


def expand_search_token(tok: str) -> List[str]:
    clean = tok.replace('"', "").strip()
    if not clean:
        return []
    variants = [clean]
    has_cyr = bool(re.search(r"[а-яА-ЯёЁ]", clean))
    has_lat = bool(re.search(r"[a-zA-Z]", clean))

    if has_lat:
        variants.append(clean.translate(_EN_TO_RU))
        low = clean.lower()
        ru_t = low
        for lat_seq, ru_ch in _TRANSLIT_EN_TO_RU:
            ru_t = ru_t.replace(lat_seq, ru_ch)
        variants.append(ru_t)
    if has_cyr:
        variants.append(clean.translate(_RU_TO_EN))
        variants.append("".join(_TRANSLIT_RU_TO_EN.get(ch, ch) for ch in clean.lower()))

    seen = set()
    unique: List[str] = []
    for v in variants:
        v_clean = re.sub(r'["*]+', "", v).strip()
        if v_clean and v_clean.lower() not in seen:
            seen.add(v_clean.lower())
            unique.append(v_clean)
    return unique


def cmd_status(_params: Dict[str, Any]) -> Dict[str, Any]:
    flush_pending_writes()
    with DB_LOCK:
        msg_count = DB_CONN.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
        chat_count = DB_CONN.execute("SELECT COUNT(*) FROM chats").fetchone()[0]
        media_stats = DB_CONN.execute(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes FROM media_cache"
        ).fetchone()
    db_size = os.path.getsize(DB_PATH) if os.path.exists(DB_PATH) else 0
    return {
        "engine": f"Python {sys.version.split()[0]} (SQLite FTS5 + Pillow + AES-256)",
        "pid": os.getpid(),
        "hasPillow": HAS_PILLOW,
        "hasCrypto": HAS_CRYPTO,
        "dbPath": DB_PATH,
        "dbBytes": db_size,
        "cachedChats": chat_count,
        "cachedMessages": msg_count,
        "mediaCacheCount": media_stats["cnt"] if media_stats else 0,
        "mediaCacheBytes": media_stats["bytes"] if media_stats else 0,
    }


def cmd_cache_chats(params: Dict[str, Any]) -> Dict[str, Any]:
    chats = params.get("chats") or []
    with DB_LOCK:
        for c in chats:
            cid = str(c.get("id") or "")
            if not cid:
                continue
            _pending_chats[cid] = (
                cid,
                str(c.get("type") or "dm"),
                str(c.get("name") or ""),
                strip_html(c.get("lastMsg")),
                int(c.get("lastMsgAt") or 0),
                json.dumps(c, ensure_ascii=False),
            )
    _schedule_flush()
    return {"queued": len(chats)}


def cmd_cache_messages(params: Dict[str, Any]) -> Dict[str, Any]:
    chat_id = str(params.get("chatId") or "")
    msgs = params.get("messages") or []
    if not chat_id or not msgs:
        return {"queued": 0}
    queued = 0
    with DB_LOCK:
        for m in msgs:
            mid = str(m.get("id") or "")
            if not mid:
                continue
            author = str(m.get("author") or "")
            uid = str(m.get("uid") or "")
            mtype = str(m.get("type") or "text")
            clean_text = strip_html(m.get("text") or m.get("caption") or "")
            at_ms = int(m.get("at") or m.get("_atMs") or m.get("timestamp") or 0)

            slim = dict(m)
            for heavy_key in ("photoUrl", "fileUrl", "audioUrl", "voiceUrl", "stickerUrl"):
                v = slim.get(heavy_key)
                if isinstance(v, str) and len(v) > 220000 and v.startswith("data:"):
                    slim[heavy_key] = "[cached-media]"

            _pending_msgs[(chat_id, mid)] = (
                mid,
                chat_id,
                author,
                uid,
                mtype,
                clean_text,
                at_ms,
                json.dumps(slim, ensure_ascii=False),
            )
            queued += 1
    _schedule_flush()
    return {"queued": queued}


def cmd_search_messages(params: Dict[str, Any]) -> Dict[str, Any]:
    query = str(params.get("query") or "").strip()
    chat_id = str(params.get("chatId") or "").strip()
    limit = max(1, min(100, int(params.get("limit") or 40)))
    if not query:
        return {"hits": []}

    flush_pending_writes()

    raw_tokens = [t.strip() for t in query.split() if t.strip()]
    group_exprs: List[str] = []
    expanded_flat: List[str] = []
    for tok in raw_tokens:
        variants = expand_search_token(tok)
        if variants:
            expanded_flat.extend(variants)
            group_exprs.append("(" + " OR ".join(f'"{v}"*' for v in variants) + ")")

    fts_expr = " AND ".join(group_exprs)

    rows: List[sqlite3.Row] = []
    with DB_LOCK:
        if fts_expr:
            try:
                sql = """
                    SELECT m.id, m.chat_id, m.author, m.uid, m.type, m.text, m.at_ms, c.name AS chat_name,
                           bm25(messages_fts, 1.0, 2.0) AS rank_score
                    FROM messages_fts f
                    JOIN messages m ON m.chat_id = f.chat_id AND m.id = f.msg_id
                    LEFT JOIN chats c ON c.id = m.chat_id
                    WHERE messages_fts MATCH ?
                """
                args: List[Any] = [fts_expr]
                if chat_id:
                    sql += " AND m.chat_id = ?"
                    args.append(chat_id)
                sql += " ORDER BY rank_score ASC, m.at_ms DESC LIMIT ?"
                args.append(limit)
                rows = DB_CONN.execute(sql, args).fetchall()
            except Exception:
                rows = []

        if not rows:
            like_terms = expanded_flat[:4] if expanded_flat else [query]
            where_likes = " OR ".join("m.text LIKE ?" for _ in like_terms)
            sql = f"""
                SELECT m.id, m.chat_id, m.author, m.uid, m.type, m.text, m.at_ms, c.name AS chat_name
                FROM messages m
                LEFT JOIN chats c ON c.id = m.chat_id
                WHERE ({where_likes})
            """
            args = [f"%{t}%" for t in like_terms]
            if chat_id:
                sql += " AND m.chat_id = ?"
                args.append(chat_id)
            sql += " ORDER BY m.at_ms DESC LIMIT ?"
            args.append(limit)
            rows = DB_CONN.execute(sql, args).fetchall()

    hits = [
        {
            "id": r["id"],
            "chatId": r["chat_id"],
            "chatName": r["chat_name"] or "",
            "author": r["author"] or "",
            "uid": r["uid"] or "",
            "type": r["type"] or "text",
            "text": r["text"] or "",
            "atMs": r["at_ms"] or 0,
        }
        for r in rows
    ]
    return {"hits": hits}


def cmd_get_cached_messages(params: Dict[str, Any]) -> Dict[str, Any]:
    chat_id = str(params.get("chatId") or "")
    limit = max(1, min(300, int(params.get("limit") or 100)))
    if not chat_id:
        return {"messages": []}
    flush_pending_writes()
    with DB_LOCK:
        rows = DB_CONN.execute(
            "SELECT raw_json FROM messages WHERE chat_id=? ORDER BY at_ms DESC LIMIT ?",
            (chat_id, limit),
        ).fetchall()
    msgs = [json.loads(r["raw_json"]) for r in reversed(rows)]
    return {"messages": msgs}


def cmd_clear_cache(_params: Dict[str, Any]) -> Dict[str, Any]:
    with DB_LOCK:
        _pending_chats.clear()
        _pending_msgs.clear()
        DB_CONN.executescript(
            "DELETE FROM messages; DELETE FROM messages_fts; DELETE FROM chats; DELETE FROM media_cache; VACUUM;"
        )
    if os.path.isdir(MEDIA_CACHE_DIR):
        for name in os.listdir(MEDIA_CACHE_DIR):
            try:
                os.unlink(os.path.join(MEDIA_CACHE_DIR, name))
            except OSError:
                pass
    return {"cleared": True}


def cmd_cache_media_put(params: Dict[str, Any]) -> Dict[str, Any]:
    key = re.sub(r"[^a-zA-Z0-9._-]+", "_", str(params.get("key") or ""))
    src = str(params.get("dataUrl") or "")
    if not key or not src:
        raise ValueError("Missing key or dataUrl")
    raw = decode_data_url(src)
    fpath = os.path.join(MEDIA_CACHE_DIR, f"{key}.bin")
    with open(fpath, "wb") as f:
        f.write(raw)
    now_ms = int(time.time() * 1000)
    with DB_LOCK:
        DB_CONN.execute(
            """
            INSERT INTO media_cache(cache_key, file_path, size_bytes, last_access_ms)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                file_path=excluded.file_path,
                size_bytes=excluded.size_bytes,
                last_access_ms=excluded.last_access_ms
            """,
            (key, fpath, len(raw), now_ms),
        )
        DB_CONN.commit()
    return {"cached": True, "sizeBytes": len(raw)}


def cmd_cache_media_get(params: Dict[str, Any]) -> Dict[str, Any]:
    key = re.sub(r"[^a-zA-Z0-9._-]+", "_", str(params.get("key") or ""))
    mime = str(params.get("mime") or "image/jpeg")
    if not key:
        return {"hit": False}
    now_ms = int(time.time() * 1000)
    with DB_LOCK:
        row = DB_CONN.execute("SELECT file_path FROM media_cache WHERE cache_key=?", (key,)).fetchone()
        if not row or not os.path.exists(row["file_path"]):
            return {"hit": False}
        DB_CONN.execute("UPDATE media_cache SET last_access_ms=? WHERE cache_key=?", (now_ms, key))
        DB_CONN.commit()
        fpath = row["file_path"]
    with open(fpath, "rb") as f:
        raw = f.read()
    return {"hit": True, "dataUrl": encode_data_url(raw, mime), "sizeBytes": len(raw)}


def cmd_cache_prune(params: Dict[str, Any]) -> Dict[str, Any]:
    max_msgs = max(500, int(params.get("maxMessages") or DEFAULT_MAX_MESSAGES))
    max_bytes = max(10 * 1024 * 1024, int(params.get("maxMediaBytes") or DEFAULT_MAX_MEDIA_BYTES))
    flush_pending_writes()
    deleted_msgs = 0
    evicted_media = 0

    with DB_LOCK:
        total_msgs = DB_CONN.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
        if total_msgs > max_msgs:
            to_drop = total_msgs - max_msgs
            old_rows = DB_CONN.execute(
                "SELECT chat_id, id FROM messages ORDER BY at_ms ASC LIMIT ?",
                (to_drop,),
            ).fetchall()
            if old_rows:
                keys = [(r["chat_id"], r["id"]) for r in old_rows]
                DB_CONN.executemany("DELETE FROM messages WHERE chat_id=? AND id=?", keys)
                DB_CONN.executemany("DELETE FROM messages_fts WHERE chat_id=? AND msg_id=?", keys)
                deleted_msgs = len(keys)

        media_rows = DB_CONN.execute(
            "SELECT cache_key, file_path, size_bytes FROM media_cache ORDER BY last_access_ms DESC"
        ).fetchall()
        running_bytes = 0
        evict_keys: List[Tuple[str]] = []
        for r in media_rows:
            running_bytes += int(r["size_bytes"] or 0)
            if running_bytes > max_bytes:
                evict_keys.append((r["cache_key"],))
                try:
                    if r["file_path"] and os.path.exists(r["file_path"]):
                        os.unlink(r["file_path"])
                except OSError:
                    pass
        if evict_keys:
            DB_CONN.executemany("DELETE FROM media_cache WHERE cache_key=?", evict_keys)
            evicted_media = len(evict_keys)
        DB_CONN.commit()

    return {"deletedMessages": deleted_msgs, "evictedMediaFiles": evicted_media}


def _build_blurred_thumb(img: Any) -> str:
    thumb = img.convert("RGB")
    thumb.thumbnail((28, 28), Image.Resampling.BILINEAR)
    thumb = thumb.filter(ImageFilter.GaussianBlur(radius=1.6))
    t_out = io.BytesIO()
    thumb.save(t_out, format="JPEG", quality=52, optimize=True)
    return encode_data_url(t_out.getvalue(), "image/jpeg")


def cmd_optimize_image(params: Dict[str, Any]) -> Dict[str, Any]:
    if not HAS_PILLOW:
        raise RuntimeError("Pillow is not installed")
    src = str(params.get("source") or "")
    kind = str(params.get("kind") or "photo")  # photo | sticker | custom_emoji | story | avatar
    raw = decode_data_url(src)
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
    orig_w, orig_h = img.width, img.height

    if kind == "sticker":
        img = img.convert("RGBA")
        img.thumbnail((512, 512), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        img.save(out, format="WEBP", quality=88, method=5)
        return {"dataUrl": encode_data_url(out.getvalue(), "image/webp"), "width": img.width, "height": img.height}

    if kind == "custom_emoji":
        img = img.convert("RGBA")
        side = min(img.width, img.height)
        left = (img.width - side) // 2
        top = (img.height - side) // 2
        img = img.crop((left, top, left + side, top + side)).resize((128, 128), Image.Resampling.LANCZOS)
        mask = Image.new("L", (128, 128), 0)
        draw = ImageDraw.Draw(mask)
        draw.rounded_rectangle([(0, 0), (127, 127)], radius=28, fill=255)
        img.putalpha(mask)
        out = io.BytesIO()
        img.save(out, format="WEBP", quality=90)
        return {"dataUrl": encode_data_url(out.getvalue(), "image/webp"), "width": 128, "height": 128}

    max_dim = 1080 if kind == "story" else 512 if kind == "avatar" else 1440
    img = img.convert("RGB")
    img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    thumb_url = _build_blurred_thumb(img)
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=86, optimize=True)
    return {
        "dataUrl": encode_data_url(out.getvalue(), "image/jpeg"),
        "thumbDataUrl": thumb_url,
        "width": img.width,
        "height": img.height,
        "origWidth": orig_w,
        "origHeight": orig_h,
    }


def cmd_capture_screenshot(_params: Dict[str, Any]) -> Dict[str, Any]:
    if not HAS_PILLOW:
        raise RuntimeError("Pillow ImageGrab unavailable")
    shot = ImageGrab.grab(all_screens=False)
    shot.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    shot.convert("RGB").save(out, format="JPEG", quality=88, optimize=True)
    return {
        "dataUrl": encode_data_url(out.getvalue(), "image/jpeg"),
        "width": shot.width,
        "height": shot.height,
        "fileName": f"screenshot_{datetime.now().strftime('%Y%m%d_%H%M%S')}.jpg",
    }


def _derive_aes_key(password: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=310000,
    )
    return kdf.derive(password.encode("utf-8"))


def _chunk_nonce(base_nonce: bytes, chunk_idx: int) -> bytes:
    prefix = base_nonce[:8]
    tail = int.from_bytes(base_nonce[8:12], "big") ^ (chunk_idx & 0xFFFFFFFF)
    return prefix + tail.to_bytes(4, "big")


def cmd_export_chat(params: Dict[str, Any]) -> Dict[str, Any]:
    out_path = str(params.get("outPath") or "")
    fmt = str(params.get("format") or "html").lower()  # html | json | ncvault
    chat_name = str(params.get("chatName") or "NonsenseChat Export")
    messages = params.get("messages") or []
    password = str(params.get("password") or "")
    if not out_path:
        raise ValueError("Missing outPath")

    exported_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    clean_items = []
    for m in messages:
        at_ms = int(m.get("at") or m.get("_atMs") or m.get("timestamp") or 0)
        ts_str = datetime.fromtimestamp(at_ms / 1000.0).strftime("%d.%m.%Y %H:%M") if at_ms else ""
        clean_items.append(
            {
                "id": m.get("id", ""),
                "author": m.get("author", "Пользователь"),
                "type": m.get("type", "text"),
                "text": strip_html(m.get("text") or m.get("caption") or ""),
                "timestamp": at_ms,
                "date": ts_str,
            }
        )

    if fmt == "json":
        payload = {
            "app": "NonsenseChat Desktop v3.1",
            "chatName": chat_name,
            "exportedAt": exported_at,
            "count": len(clean_items),
            "messages": clean_items,
        }
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        return {"outPath": out_path, "count": len(clean_items), "format": "json"}

    if fmt == "ncvault":
        if not HAS_CRYPTO:
            raise RuntimeError("cryptography library unavailable")
        if len(password) < 3:
            raise ValueError("Пароль должен быть не менее 3 символов")
        salt = os.urandom(16)
        base_nonce = os.urandom(12)
        key = _derive_aes_key(password, salt)
        aesgcm = AESGCM(key)

        plain_stream = io.BytesIO(
            json.dumps(
                {
                    "app": "NonsenseChat Encrypted Archive",
                    "chatName": chat_name,
                    "exportedAt": exported_at,
                    "messages": clean_items,
                },
                ensure_ascii=False,
            ).encode("utf-8")
        )

        total_plain = len(plain_stream.getvalue())
        chunk_count = max(1, (total_plain + CHUNK_SIZE_BYTES - 1) // CHUNK_SIZE_BYTES)
        header_bytes = json.dumps(
            {
                "magic": "NCVAULT_V2",
                "kdf": "PBKDF2-HMAC-SHA256-310000",
                "salt": base64.b64encode(salt).decode("ascii"),
                "baseNonce": base64.b64encode(base_nonce).decode("ascii"),
                "chunkSize": CHUNK_SIZE_BYTES,
                "chunkCount": chunk_count,
            },
            ensure_ascii=False,
        ).encode("utf-8")

        with open(out_path, "wb") as f:
            f.write(NCVAULT_V2_MAGIC)
            f.write(struct.pack(">I", len(header_bytes)))
            f.write(header_bytes)
            for idx in range(chunk_count):
                chunk = plain_stream.read(CHUNK_SIZE_BYTES)
                aad = f"NCVAULT_V2:{idx}".encode("ascii")
                cipher = aesgcm.encrypt(_chunk_nonce(base_nonce, idx), chunk, aad)
                f.write(struct.pack(">I", len(cipher)))
                f.write(cipher)

        return {"outPath": out_path, "count": len(clean_items), "format": "ncvault", "version": 2, "chunks": chunk_count}

    rows_html = []
    for it in clean_items:
        rows_html.append(
            f'<div class="msg"><div class="meta"><b>{html.escape(str(it["author"]))}</b>'
            f'<span>{html.escape(str(it["date"]))} · {html.escape(str(it["type"]))}</span></div>'
            f'<div class="body">{html.escape(str(it["text"]) or "[" + str(it["type"]) + "]").replace(chr(10), "<br/>")}</div></div>'
        )
    doc = f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<title>{html.escape(chat_name)} — NonsenseChat Export</title>
<style>
  body {{ margin:0; padding:28px; background:#090d16; color:#f1f5f9; font-family:'Segoe UI',system-ui,sans-serif; }}
  .wrap {{ max-width:860px; margin:0 auto; }}
  .head {{ background:rgba(20,30,50,.85); border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:20px 24px; margin-bottom:18px; }}
  .head h1 {{ margin:0 0 6px; font-size:22px; }}
  .sub {{ color:#94a3b8; font-size:13px; }}
  .msg {{ background:rgba(16,25,44,.78); border:1px solid rgba(255,255,255,.08); border-radius:16px; padding:12px 16px; margin-bottom:10px; }}
  .meta {{ display:flex; justify-content:space-between; margin-bottom:6px; font-size:12.5px; color:#60a5fa; }}
  .meta span {{ color:#94a3b8; font-weight:400; }}
  .body {{ font-size:14.5px; line-height:1.45; word-break:break-word; }}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <h1>{html.escape(chat_name)}</h1>
    <div class="sub">Экспорт NonsenseChat Desktop · {html.escape(exported_at)} · Сообщений: {len(clean_items)}</div>
  </div>
  {''.join(rows_html)}
</div>
</body>
</html>"""
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(doc)
    return {"outPath": out_path, "count": len(clean_items), "format": "html"}


def cmd_import_encrypted_chat(params: Dict[str, Any]) -> Dict[str, Any]:
    if not HAS_CRYPTO:
        raise RuntimeError("cryptography library unavailable")
    in_path = str(params.get("inPath") or "")
    password = str(params.get("password") or "")
    if not in_path or not os.path.exists(in_path):
        raise ValueError("Файл архива не найден")

    with open(in_path, "rb") as f:
        magic = f.read(4)
        if magic == NCVAULT_V2_MAGIC:
            hdr_len = struct.unpack(">I", f.read(4))[0]
            env = json.loads(f.read(hdr_len).decode("utf-8"))
            salt = base64.b64decode(env["salt"])
            base_nonce = base64.b64decode(env["baseNonce"])
            chunk_count = int(env["chunkCount"])
            key = _derive_aes_key(password, salt)
            aesgcm = AESGCM(key)
            out_buf = io.BytesIO()
            for idx in range(chunk_count):
                clen_raw = f.read(4)
                if len(clen_raw) < 4:
                    raise ValueError("Архив повреждён (unexpected EOF)")
                clen = struct.unpack(">I", clen_raw)[0]
                cipher = f.read(clen)
                aad = f"NCVAULT_V2:{idx}".encode("ascii")
                out_buf.write(aesgcm.decrypt(_chunk_nonce(base_nonce, idx), cipher, aad))
            return json.loads(out_buf.getvalue().decode("utf-8"))

    # Backward compatibility with NCVAULT_V1 JSON envelope
    with open(in_path, "r", encoding="utf-8") as f:
        env = json.load(f)
    if env.get("magic") != "NCVAULT_V1":
        raise ValueError("Неизвестный формат файла .ncvault")
    salt = base64.b64decode(env["salt"])
    nonce = base64.b64decode(env["nonce"])
    cipher = base64.b64decode(env["ciphertext"])
    key = _derive_aes_key(password, salt)
    plain = AESGCM(key).decrypt(nonce, cipher, b"NCVAULT_V1")
    return json.loads(plain.decode("utf-8"))


HANDLERS = {
    "status": cmd_status,
    "ping": cmd_status,
    "cache_chats": cmd_cache_chats,
    "cache_messages": cmd_cache_messages,
    "search_messages": cmd_search_messages,
    "get_cached_messages": cmd_get_cached_messages,
    "clear_cache": cmd_clear_cache,
    "cache_media_put": cmd_cache_media_put,
    "cache_media_get": cmd_cache_media_get,
    "cache_prune": cmd_cache_prune,
    "optimize_image": cmd_optimize_image,
    "capture_screenshot": cmd_capture_screenshot,
    "export_chat": cmd_export_chat,
    "import_encrypted_chat": cmd_import_encrypted_chat,
}


def main() -> None:
    emit({"event": "ready", **cmd_status({})})
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        req_id = ""
        try:
            req = json.loads(line)
            req_id = str(req.get("id") or "")
            method = str(req.get("method") or "")
            params = req.get("params") or {}
            if method == "quit":
                flush_pending_writes()
                emit({"id": req_id, "ok": True, "result": {"bye": True}})
                break
            fn = HANDLERS.get(method)
            if not fn:
                emit({"id": req_id, "ok": False, "error": f"unknown method: {method}"})
            else:
                res = fn(params)
                emit({"id": req_id, "ok": True, "result": res})
        except Exception as exc:
            emit(
                {
                    "id": req_id,
                    "ok": False,
                    "error": str(exc),
                    "trace": traceback.format_exc(limit=3),
                }
            )


if __name__ == "__main__":
    main()
