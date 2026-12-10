// Converter for the newer chess.com variants PGN export format.
//
// Since late 2026 chess.com exports variant games as (almost) standard PGN:
//   [Variant "Seirawan Chess"]
//   [FEN "<chess.com specific FEN with extra fields>"]
//   1. e4 {[%clk 0:09:52.39] [%ts 7881]} 1... c5 {...}
//   2. Nf3&P {...} 2... Nc6&H@b8 {...}
//   ...
//   31. R {...} 0-1
//
// Differences to the legacy PGN4 format (14x14 coordinates, "h5-h7 .. g10-g8"):
// - moves are SAN on the real board size
// - Seirawan gating is written as "&H@b8" (gate a hawk on b8), "&P" means no gating
// - game end markers like "R" (resign) or "T" (timeout) appear as moves
// - duck chess moves carry the duck placement: "e4&Θ@e6" (first placement), "b6&Θd3"
// - some variants use their own piece letters (e.g. paradigm "Ξ", chaturanga "F"/"I")
// - the FEN header contains chess.com specific extensions

// chess.com variant name (lowercased, without spaces/hyphens) -> Fairy-Stockfish variant
const VARIANT_ALIASES = {
    'seirawanchess': 'seirawan',
    'gothicchess': 'gothic',
    'capablancachess': 'capablanca',
    'chess960': 'chess960',
    'fischerrandom': 'chess960',
    'kingofthehill': 'kingofthehill',
    'threecheck': '3check',
    '3check': '3check',
    'paradigmchess': 'paradigm',
    'paradigmchess30': 'paradigm',
    'duckchess': 'duck',
    'giveaway': 'giveaway',
    'antichess': 'antichess',
    'atomic': 'atomic',
    'crazyhouse': 'crazyhouse',
    'horde': 'horde',
    'racingkings': 'racingkings',
};

// Non-ASCII piece letters used by chess.com, per Fairy-Stockfish variant
const PIECE_SYMBOLS = {
    'paradigm': { 'Ξ': 'B', 'ξ': 'b' },
    // chess.com: I = elephant (alfil), F = ferz
    'chaturanga': { 'I': 'B', 'i': 'b', 'F': 'Q', 'f': 'q' },
    // chess.com: E = chancellor (R+N), H = archbishop (B+N)
    'gothic': { 'E': 'C', 'e': 'c', 'H': 'A', 'h': 'a' },
};

// Single letter "moves" chess.com uses to mark the end of the game
// (R = resign, T = timeout, S = stalemate/claim, D = draw, ...)
const GAME_END_TOKEN = /^[A-Z]$/;
const RESULT_TOKEN = /^(1-0|0-1|1\/2-1\/2|\*)$/;
const MOVE_NUMBER_TOKEN = /^\d+\.(\.\.)?$/;

// Legacy PGN4 exports use 14x14 coordinates with dashes ("h5-h7", "Nj11-i9")
// and ".." as move separator.
export function isLegacyPgn4(text) {
    return /\[StartFen4 /.test(text)
        || /\s\.\.\s/.test(text)
        || /(^|\s)[A-Z]?[a-n]\d{1,2}-[a-n]\d{1,2}/m.test(text);
}

function normalizeName(name) {
    return name.toLowerCase().replace(/[\s\-_]/g, '');
}

export function resolveVariant(ffish, variantHeader, ruleVariants) {
    const available = ffish.variants().split(' ');
    const key = normalizeName(variantHeader || '');
    const candidates = [VARIANT_ALIASES[key], key, key.replace(/chess$/, '')];
    let variant = candidates.find(v => v && available.includes(v));
    if (!variant && /chess960/i.test(ruleVariants || '') && available.includes('chess960')) {
        variant = 'chess960';
    }
    if (!variant) {
        throw new Error(`Unsupported variant: "${variantHeader}"`);
    }
    if (variant === 'chess' && /chess960/i.test(ruleVariants || '')) {
        variant = 'chess960';
    }
    return variant;
}

// Map chess.com piece letters to Fairy-Stockfish ones.
// In move text only uppercase letters denote pieces (lowercase are files).
function replacePieceSymbols(text, variant, { board = false } = {}) {
    const map = PIECE_SYMBOLS[variant];
    if (!map) return text;
    return text.replace(/./gu, ch => {
        if (!(ch in map)) return ch;
        if (!board && ch === ch.toLowerCase() && ch !== ch.toUpperCase() && /[a-z]/.test(ch)) return ch;
        return map[ch];
    });
}

// Turn the chess.com FEN into one Fairy-Stockfish accepts, or fall back to the
// variant's starting position.
function resolveFen(ffish, variant, fenHeader) {
    const startFen = ffish.startingFen(variant);
    if (!fenHeader) return startFen;

    const fields = fenHeader.trim().split(/\s+/);
    const board = replacePieceSymbols(fields[0], variant, { board: true });
    // chess.com specific board extensions (e.g. "&8" Seirawan hand rows, "^" hill markers)
    if (/[&^]/.test(board)) return startFen;

    const side = fields[1] || 'w';
    const castling = fields[2] || '-';
    const ep = fields[3] || '-';
    const halfmove = /^\d+$/.test(fields[4]) ? fields[4] : '0';
    const fullmove = /^\d+$/.test(fields[5]) ? fields[5] : '1';

    const tries = [
        [board, side, castling, ep, halfmove, fullmove].join(' '),
        // chess.com writes 960 castling rights like "7:Q3:K7:q3:k"; assume full rights
        [board, side, 'KQkq', ep, halfmove, fullmove].join(' '),
        [board, side, '-', ep, halfmove, fullmove].join(' '),
    ];
    const isChess960 = variant === 'chess960';
    for (const fen of tries) {
        if (ffish.validateFen(fen, variant, isChess960) === 1) {
            // Let ffish normalize it (e.g. castling rights notation)
            const b = new ffish.Board(variant, fen, isChess960);
            const normalized = b.fen();
            b.delete();
            return normalized;
        }
    }
    return startFen;
}

// Split text into games: a block of header lines followed by movetext.
function splitGames(text) {
    const games = [];
    let current = null;
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith('[')) {
            if (!current || current.moves.length) {
                current = { headers: [], moves: [] };
                games.push(current);
            }
            current.headers.push(trimmed);
        } else if (trimmed) {
            if (!current) {
                current = { headers: [], moves: [] };
                games.push(current);
            }
            current.moves.push(trimmed);
        }
    }
    return games;
}

function parseHeader(line) {
    const m = line.match(/^\[(\w+)\s+"(.*)"\]$/);
    return m ? { name: m[1], value: m[2] } : null;
}

function tokenizeMovetext(text) {
    const tokens = [];
    const re = /\{[^}]*\}|\([^)]*\)|\$\d+|[^\s{}()]+/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        const t = m[0];
        if (t.startsWith('{')) tokens.push({ type: 'comment', text: t });
        else if (t.startsWith('(') || t.startsWith('$')) continue; // variations/NAGs are dropped
        else if (MOVE_NUMBER_TOKEN.test(t)) continue;
        else if (RESULT_TOKEN.test(t)) tokens.push({ type: 'result', text: t });
        else {
            // "1.e4" style
            const stripped = t.replace(/^\d+\.(\.\.)?/, '');
            if (stripped) tokens.push({ type: 'move', text: stripped });
        }
    }
    return tokens;
}

const SAN_RE = /^([A-Z]?)([a-z]?)(\d*)x?([a-z]\d+)(?:=?([A-Z]))?$/;

function cleanSan(san) {
    return san.replace(/[+#!?]/g, '');
}

// Find the UCI move matching a chess.com SAN token on the given board.
function findMove(board, token) {
    let san = token;
    let gate = null;      // { piece, square } or 'none'
    const amp = san.indexOf('&');
    if (amp >= 0) {
        const suffix = san.slice(amp + 1);
        san = san.slice(0, amp);
        const duck = suffix.match(/^Θ@?([a-z]\d+)$/);
        const g = suffix.match(/^([A-Z])@([a-z]\d+)$/);
        if (duck) gate = { duck: duck[1] };
        else if (g) gate = { piece: g[1], square: g[2] };
        else gate = 'none';
    }
    san = cleanSan(san);

    const legal = board.legalMoves().split(' ').filter(Boolean);
    const candidates = legal.map(uci => {
        // Fairy-Stockfish SAN: "Nc6/H", "O-O/Eh1" (gating), "e4,e6" (duck)
        const [move, duck] = board.sanMove(uci).split(',');
        const [base, gateInfo] = move.split('/');
        return {
            uci,
            base: cleanSan(base),
            gateInfo: gateInfo ? cleanSan(gateInfo) : null,
            duck: duck ? cleanSan(duck) : null,
        };
    });

    const gateMatches = c => {
        if (gate?.duck) return c.duck === gate.duck;
        if (c.duck) return false;
        if (gate === null || gate === 'none') return c.gateInfo === null;
        if (!c.gateInfo || c.gateInfo[0] !== gate.piece) return false;
        const sq = c.gateInfo.slice(1);
        return !sq || sq === gate.square;
    };

    // 1. exact SAN match
    let found = candidates.filter(c => c.base === san && gateMatches(c));
    if (found.length === 1) return found[0].uci;

    // 2. loose match (tolerates different disambiguation conventions)
    const p = san.match(SAN_RE);
    if (p) {
        found = candidates.filter(c => {
            const q = c.base.match(SAN_RE);
            if (!q || q[1] !== p[1] || q[4] !== p[4] || (q[5] || '') !== (p[5] || '')) return false;
            const from = c.uci.match(/^[a-z]\d+/)?.[0] || '';
            if (p[2] && from[0] !== p[2]) return false;
            if (p[3] && from.slice(1) !== p[3]) return false;
            return gateMatches(c);
        });
        if (found.length === 1) return found[0].uci;
    }
    return null;
}

function formatVariantName(variant) {
    if (variant === 'chess960') return 'Chess960';
    return variant.charAt(0).toUpperCase() + variant.slice(1);
}

function convertGame(ffish, game, overrideVariant) {
    const headers = game.headers.map(parseHeader).filter(Boolean);
    const get = name => headers.find(h => h.name === name)?.value;

    const variant = overrideVariant || resolveVariant(ffish, get('Variant'), get('RuleVariants'));
    const isChess960 = variant === 'chess960';
    const startFen = resolveFen(ffish, variant, get('FEN'));
    const isStandardStart = startFen === ffish.startingFen(variant);

    let out = '';
    for (const h of headers) {
        if (['Variant', 'FEN', 'SetUp'].includes(h.name)) continue;
        out += `[${h.name} "${h.value}"]\n`;
        if (h.name === 'Site') out += `[Variant "${formatVariantName(variant)}"]\n`;
    }
    if (!get('Site')) out += `[Variant "${formatVariantName(variant)}"]\n`;
    if (!isStandardStart) out += `[SetUp "1"]\n[FEN "${startFen}"]\n`;
    out += '\n';

    const tokens = tokenizeMovetext(replacePieceSymbols(game.moves.join(' '), variant));
    const board = new ffish.Board(variant, startFen, isChess960);
    const parts = [];
    let result = get('Result') || '*';
    let skipComments = false;
    let lastWasComment = false;
    try {
        for (const token of tokens) {
            if (token.type === 'result') {
                result = token.text;
                continue;
            }
            if (token.type === 'comment') {
                if (!skipComments) {
                    parts.push(token.text);
                    lastWasComment = true;
                }
                continue;
            }
            skipComments = false;
            if (GAME_END_TOKEN.test(token.text)) {
                // Resignation/timeout marker, not a real move; drop it and its comment
                skipComments = true;
                continue;
            }
            const uci = findMove(board, token.text);
            if (!uci) {
                const ply = board.gamePly();
                const moveNo = `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'}`;
                throw new Error(`Could not match move ${moveNo} ${token.text} (${variant}, FEN ${board.fen()})`);
            }
            const whiteToMove = board.turn();
            const number = board.fullmoveNumber();
            const san = board.sanMove(uci);
            if (whiteToMove) parts.push(`${number}.`);
            else if (lastWasComment || parts.length === 0) parts.push(`${number}...`);
            parts.push(san);
            board.push(uci);
            lastWasComment = false;
        }
    } finally {
        board.delete();
    }
    parts.push(result);

    // Wrap lines: start a new line before each white move number
    const lines = [];
    let line = [];
    for (const p of parts) {
        if (/^\d+\.$/.test(p) && line.length) {
            lines.push(line.join(' '));
            line = [];
        }
        line.push(p);
    }
    if (line.length) lines.push(line.join(' '));
    return out + lines.join('\n') + '\n';
}

export function convertChessComPgn(ffish, text, overrideVariant) {
    return splitGames(text)
        .filter(g => g.moves.length || g.headers.length)
        .map(g => convertGame(ffish, g, overrideVariant))
        .join('\n');
}
