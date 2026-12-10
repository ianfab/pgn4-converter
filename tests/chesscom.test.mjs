// Node tests for the chess.com variants PGN format converter.
// Run with: node tests/chesscom.test.mjs  (after `npm install`)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Module from '../lib/ffish.js';
import { convertChessComPgn, isLegacyPgn4 } from '../chesscom.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ffish = await new Module({ wasmBinary: fs.readFileSync(path.join(root, 'ffish.wasm')) });
ffish.loadVariantConfig(fs.readFileSync(path.join(root, 'variants.ini'), 'utf8'));

// fixture -> [expected Variant header, number of plies, some expected SAN tokens]
const cases = {
    'seirawan.pgn': ['Seirawan', 60, ['Nc6/H', 'O-O/Eh1', 'O-O/Eh8', 'Bh6/H', 'Eg6', 'Qxd2']],
    'kingofthehill.pgn': ['Kingofthehill', 72, ['Nge7', 'Rhc1', 'Kg7']],
    'chess960.pgn': ['Chess960', 65, ['Ncxa6', 'N3e2', 'O-O', 'Nxc8+']],
    'horde.pgn': ['Horde', 143, ['e8=Q', 'Qxc5']],
    'paradigm.pgn': ['Paradigm', 8, ['Bd2', 'Bxe5']],
    'chaturanga.pgn': ['Chaturanga', 168, ['f1=Q', 'b8=Q', 'Rxe8#']],
    'gothic.pgn': ['Gothic', 46, ['Cf6+', 'Af6', 'Cxg3#']],
    'duck.pgn': ['Duck', 46, ['e4,e6', 'b6,d3', 'O-O,f6', 'Qxd2,c2']],
};

let failed = 0;
const check = (cond, msg) => {
    if (!cond) { failed++; console.log(`  ❌ ${msg}`); }
};

for (const [file, [variant, plies, sans]] of Object.entries(cases)) {
    const input = fs.readFileSync(path.join(root, 'tests', 'fixtures', file), 'utf8');
    console.log(`${file}`);
    const failedBefore = failed;
    check(!isLegacyPgn4(input), 'detected as legacy PGN4');
    let out;
    try {
        out = convertChessComPgn(ffish, input);
    } catch (e) {
        check(false, `conversion failed: ${e.message}`);
        continue;
    }
    check(out.includes(`[Variant "${variant}"]`), `Variant header "${variant}" missing`);
    for (const san of sans) check(out.split(/\s+/).includes(san), `expected move ${san}`);
    check(!/&|Θ|Ξ/.test(out.replace(/\[.*\]/g, '')), 'chess.com specific notation left in moves');

    // Re-read the output with ffish to make sure it is valid PGN for the variant
    const game = ffish.readGamePGN(out);
    const moves = game.mainlineMoves().split(' ').filter(Boolean);
    check(moves.length === plies, `expected ${plies} plies, ffish read ${moves.length}`);
    game.delete();
    if (failed === failedBefore) console.log('  ✅ ok');
}

// Legacy format is still detected
check(isLegacyPgn4('1. h5-h7 .. g10-g8\n2. h7xg8 .. Nj11-i9'), 'legacy PGN4 not detected');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll chess.com format tests passed');
process.exit(failed ? 1 : 0);
