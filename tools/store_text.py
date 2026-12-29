"""The texts of the store build (tools/make-android.py --store play).

The launcher's files are shared by every platform, and written for the others too: comments and sentences there name
Apple's Aerial videos, GitHub, APL Launcher Setup or a Samsung screen. None of it belongs in the package a store
reviews. This module works on the copy in the Android assets only, never on launcher/:

  strip(js)            the same code without its comments (their lines are kept, so an error still says the right line)
  strings(js)          every text of the code, with its line
  replace(js, table)   texts changed: { old: new }

android/store/texts.json says what changes and what may stay; make-android.py stops with the list of lines when a
word of its "never" list is still there. A text added later by somebody else is caught that way, not by a reader.
"""
import json, re

ID = re.compile(r"[A-Za-z0-9_$]")
# After these a "/" starts a regular expression, not a division
BEFORE_REGEX = set("(,=:[!&|?{};+-*%~^<>\n") | {""}
WORDS = {"return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "instanceof"}


def tokens(js):
    """(kind, start, end): "code", "comment", "string", "regex". Enough for the launcher's ES5; a template literal is
    taken as a string."""
    out, i, n, last, word, mark = [], 0, len(js), "", "", 0

    def flush(to):
        if to > mark:
            out.append(("code", mark, to))
    while i < n:
        c = js[i]
        two = js[i:i + 2]
        if two == "//" or two == "/*":
            flush(i)
            j = js.find("\n", i) if two == "//" else js.find("*/", i + 2)
            j = n if j < 0 else (j if two == "//" else j + 2)
            out.append(("comment", i, j))
            i = mark = j
            continue
        if c in "\"'`":
            flush(i)
            j = i + 1
            while j < n and js[j] != c:
                j += 2 if js[j] == "\\" else 1
            j += 1
            out.append(("string", i, j))
            i = mark = j
            last, word = c, ""
            continue
        if c == "/" and (last in BEFORE_REGEX or word in WORDS):
            flush(i)
            j, group = i + 1, False
            while j < n and (js[j] != "/" or group):
                if js[j] == "\\":
                    j += 1
                elif js[j] == "[":
                    group = True
                elif js[j] == "]":
                    group = False
                j += 1
            j += 1
            while j < n and ID.match(js[j]):
                j += 1
            out.append(("regex", i, j))
            i = mark = j
            last, word = "/", ""
            continue
        if ID.match(c):
            word = word + c if last and ID.match(last) and i and js[i - 1] == last else c
            last = c
        elif not c.isspace():
            last, word = c, ""
        i += 1
    flush(n)
    return out


def strip(js):
    out = []
    for kind, a, b in tokens(js):
        if kind != "comment":
            out.append(js[a:b])
        else:
            out.append("\n" * js.count("\n", a, b) or " ")
    return re.sub(r"[ \t]+\n", "\n", "".join(out))


ESC = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0", "\n": ""}


def value(lit):
    """What a string of the code says."""
    def one(m):
        s = m.group(1)
        if s[0] == "u" and len(s) == 5 or s[0] == "x" and len(s) == 3:
            return chr(int(s[1:], 16))
        return ESC.get(s, s)
    return re.sub(r"\\(u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|[\s\S])", one, lit[1:-1])


def strings(js):
    out, line, at = [], 1, 0
    for kind, a, b in tokens(js):
        line += js.count("\n", at, a)
        at = a
        if kind == "string":
            out.append((line, value(js[a:b]), a, b))
    return out


def replace(js, table):
    out, at, used = [], 0, set()
    for _, v, a, b in strings(js):
        if v in table:
            out.append(js[at:a] + json.dumps(table[v], ensure_ascii=False))
            at = b
            used.add(v)
    return "".join(out) + js[at:], used


def entries(js):
    """The lines of a language table ("English": "translation"): (key, translation, start, end of the entry)."""
    s, out = strings(js), []
    i = 0
    while i + 1 < len(s):
        _, k, a, b = s[i]
        _, v, c, d = s[i + 1]
        if js[b:c].strip() == ":":
            e = d
            while e < len(js) and js[e] in " \t,":
                e += 1
            out.append((k, v, a, e))
            i += 2
        else:
            i += 1
    return out
