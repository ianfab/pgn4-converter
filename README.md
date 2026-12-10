# PGN4 to PGN Converter

A small web app that converts chess.com variant games into standard PGN, using
[Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) via
[ffish-es6](https://www.npmjs.com/package/ffish-es6) to validate the moves and write them in SAN.

Live version: https://pgn4-converter.vercel.app

*Note: Most of this repository was written with AI assistance, so double-check
the documentation before relying on it.*

## Input formats

The converter detects the format on its own.

### chess.com variants PGN (current export)

chess.com now exports variant games as PGN with SAN moves, plus a few extensions of its own:

```
[Site "https://www.chess.com/variants/game/114097707"]
[Variant "Seirawan Chess"]
[Result "0-1"]

1. e4 {[%clk 0:09:52.39]} 1... c5 {[%clk 0:09:58.261]}
2. Nf3&P 2... Nc6&H@b8
3. d4 cxd4 4. Nxd4 Nf6&P 5. Nc3&P a6 6. Be2&P e5 7. Nf3 Be7&P
8. O-O&E@h1 O-O&E@h8 9. R 0-1
```

becomes

```
[Site "https://www.chess.com/variants/game/114097707"]
[Variant "Seirawan"]
[Result "0-1"]

1. e4 {[%clk 0:09:52.39]} 1... c5 {[%clk 0:09:58.261]}
2. Nf3 Nc6/H
3. d4 cxd4
4. Nxd4 Nf6
5. Nc3 a6
6. Be2 e5
7. Nf3 Be7
8. O-O/Eh1 O-O/Eh8 0-1
```

What gets translated:

- The variant name (`Seirawan Chess`, `Chess 960`, `King of the Hill`, ...) is mapped to the
  matching Fairy-Stockfish variant.
- Seirawan gating: `&H@b8` becomes `/H` (or `/Hh1` when castling), and `&P` (no gating) is dropped.
- Duck chess: the duck placement `&Θ@e6` / `&Θe6` becomes `,e6`.
- Piece letters chess.com uses differently: `Ξ` in Paradigm, `F`/`I` in Chaturanga, `E`/`H` in Gothic.
- The chess.com FEN header is converted when the game does not start from the
  variant's usual position (e.g. Chess960), and dropped otherwise.
- Markers that chess.com writes as a last move, such as `R` (resigned) or `T` (time), are removed.
- Clock comments are kept.

Tested with Seirawan, King of the Hill, Chess960, Horde, Paradigm, Chaturanga, Gothic and Duck chess
(see `tests/fixtures`). Other variants should work if their names match a Fairy-Stockfish
variant; if a move cannot be matched, the converter reports which one.

### Legacy PGN4

Older chess.com exports used the 4-player format with 14x14 coordinates:

```
[Site "www.chess.com/variants/seirawan-chess/game/62401310"]
[Variant "FFA"]

1. h5-h7 .. g10-g8
2. h7xg8 .. Nj11-i9
3. g5-g7 .. Ni9xg8
4. Nj4-i6 .. Bf11-j7&@yH-f11
```

becomes

```
[Variant "Seirawan"]

1. e4 d5
2. exd5 Nf6
3. d4 Nxd5
4. Nf3 Bg4/H
```

Here the variant is taken from the `Site` URL, and the coordinates are shifted onto the real board.
If that goes wrong, you can set the variant and board size (files/ranks) by hand in the UI.

## Usage

Paste the game or upload a `.pgn` file, optionally pick a variant, and click "Convert to PGN".
The result can be copied or downloaded.

## Development

Requires Node.js 20 or newer.

```bash
npm install
```

```bash
npm run dev
```

`npm install` copies `ffish.js` to `lib/` and `ffish.wasm` to the project root (run
`npm run setup` to redo that). `npm run dev` serves the app on http://localhost:3000.

Code layout:

- `chesscom.js`: converter for the current chess.com PGN export
- `script.js`: UI and the legacy PGN4 converter
- `variants.ini`: extra variant definitions loaded into Fairy-Stockfish

### Tests

```bash
npm test
```

This converts every game in `tests/fixtures` and checks that Fairy-Stockfish can read the result back.
`test.html` (on the dev server) has a few manual checks for the legacy format. GitHub Actions runs
these tests plus a Playwright browser check on every push to `main` and on pull requests.

## License

MIT, see [LICENSE](LICENSE).
