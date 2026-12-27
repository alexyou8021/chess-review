# chess-review

Free chess game review that runs in the browser: https://alexyou8021.github.io/chess-review/

- Imports your games from chess.com or Lichess by username, and checks for new ones each time you open it
- Names the opening and variation White and Black played in every game, with a short note on the idea behind it
- Rates each move with Stockfish and shows accuracy, better moves and an evaluation graph
- **Retry** hides the answer on your mistakes so you can find the better move yourself
- **Recap** covers your last day, week or month: why you won or lost, early, mid and late game, tactics, strategy, openings and trouble lines
- **Retry** lets you find a better move before seeing the answer
- **Recap** sums up your last day, week or month: why you won or lost, early, mid and late game, tactics and strategy, openings, and trouble lines
- **Share** makes a link that opens the whole review; the review is stored in the link itself
- **Ask AI** explains moves and ratings, using your own free Google Gemini key and checking moves with Stockfish

Games, reviews and your Gemini key are stored only in your browser. The key is sent only to Google. Never commit a key to this repository.

## Changing it

`index.html` is the built page. Edit the files in `src/`, then run `python3 build.py` (needs Python and Node) to rebuild it.

## Credits

- Engine: [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), GPLv3 (see `COPYING-stockfish.txt`)
- Openings: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), CC0
- Rules: [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause
- Pieces: Colin M.L. Burnett

Not affiliated with chess.com or Lichess.
