# Plaque: Race to 100 (multiplayer)

![Title screen: a yellow plaque on the wall of an artery, with red blood cells drifting past](docs/cover.jpg)

An online first-person game that takes place inside an artery of the heart. Angel cells keep the artery open. Devil cells, played by real people, try to close it.

Zandrew is 99 years old. At midnight he turns 100. Every match decides if he gets there.

| | |
| :- | :- |
| **Made for** | Requirement 3: Final Project (group work) |
| **Type** | 3D first-person action: 1 against 1, 2 against 2 or 3 against 3 online, and a solo game with a story |
| **User interface** | WebGL2 with [Three.js](https://threejs.org) r188, HTML and CSS |
| **Server** | [Node.js](https://nodejs.org) with [Express](https://expressjs.com) and [Socket.IO](https://socket.io) |
| **Database** | [PostgreSQL](https://www.postgresql.org) |
| **Runs on** | A desktop or laptop browser, with a mouse and a keyboard |

## Team

| Name | Part of the work |
| :- | :- |
| **Zandrew I. Morano** | Game design, server, accounts and database |
| **Hakim D. Guinal** | Testing, Helping with gameplay, Tested the game by playing matches, Reported Bugs, Reported Connection Problems, Assisted in Live Game Demo |
| ***Donie Erl M. Bado*** | *Testing, gameplay video* |
| ***Jethro R. Hinayon*** | Testing, Tested lobby and match flow, Checked UI and HUD layout, Helped with sound and visual feedback, Documented setup and controls |
| ***Aleck lubguban*** | *Alpha Tester, Adviced for more features such as visual and auditory assistance and further tested for memory issues* |

## Contents

1. [How to play](#how-to-play)
2. [Run it on your computer](#run-it-on-your-computer)
3. [Put it online](#put-it-online)
4. [How it is built](#how-it-is-built)
5. [How the online part works](#how-the-online-part-works)
6. [Database](#database)
7. [Safety and privacy](#safety-and-privacy)
8. [Project files](#project-files)
9. [Testing](#testing)
10. [Problems and fixes](#problems-and-fixes)
11. [Credits and licenses](#credits-and-licenses)

## How to play

![A room with two teams. Robots take the empty places](docs/room.jpg)

1. Press **Play online**, type a name or sign in, and press **Create a room**.
2. Send the four letters or the link to your friends. They can be anywhere.
3. Everyone picks a team and presses **I am ready**. The host starts. Robots take the empty places.

A match has two rounds and takes about seven minutes. After the first round the teams swap sides, so everyone plays both.

| One round | Angel cells | Devil cells |
| :- | :- | :- |
| **Phase 1: The Rupture** (75 seconds) | Guard the plaque | Bite and drill until the plaque tears |
| **The plaque tears** | Choose one skill to improve | Choose one skill to improve |
| **Phase 2: The Blockage** (2 minutes) | Cut strands and clear the clot. Keep the blockage below 90%. | Spin strands and bring Clumpers. Push the blockage to 90%. |

![Before each round, the game shows your side and your skills](docs/role.jpg)

The less is left of the plaque's cap after Phase 1, the more the artery is blocked at the start of Phase 2: 30, 40, 50 or 60%. **The team that keeps the artery more open as Angels wins the match.** If both arteries closed, the team that lasted longer wins.

### Controls

| Key | Angel cell | Devil cell |
| :- | :- | :- |
| Mouse | Steer. You swim where you look. | The same |
| W, A, S, D | Swim. Let go to hover. | The same |
| Shift or Space | Dash. It goes farther with the heartbeat surge. | The same |
| Left click | **Basic shot.** Hold it to keep firing. | **Bite** an Angel or the plaque |
| Right click | **Close hit.** Strong, and it knocks enemies away. | **Spike.** Slows an Angel down. |
| Q | **Plasmin Slash.** Cuts a whole line of enemies and strands. | **Drill** into the plaque in Phase 1. Spin a **Strand** at the clot in Phase 2. |
| E | **Nitric Burst.** Throws enemies back and widens the artery. | **Call** more Devil cells |
| R | **Halo Guard.** Protects the plaque, or stops the clot. | **Dark Pulse.** The Angels lose their warning arrow. |
| Esc or P | Pause. An online match goes on. | The same |

![An Angel sees a Devil player beside the plaque](docs/angel.jpg)

![A Devil player, with a teammate, swims at an Angel](docs/devil.jpg)

### Playing alone

**Play alone** is the original game with its story: the birthday, the hospital and four endings. It takes about ten minutes and has four levels, each named after a real heart condition. You can also create a room and start it alone against robots, to practise both sides.

### Accounts

Guests can play everything. With a Google account, the game also keeps your results, your settings and your place on the leaderboard. Other players only see the nickname you choose.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer. There is no database to install: without settings, the server uses [PGlite](https://pglite.dev), a small PostgreSQL that keeps its files in the folder `data`.

```bash
npm install
npm start
```

On Windows, double-clicking `start.bat` does the same.

Then open `http://localhost:3000`. Open it in two windows to play against yourself. Other computers on the same Wi-Fi can open `http://` followed by your computer's address and `:3000`.

To try accounts without Google, copy `.env.example` to `.env` and set `TEST_SIGN_IN=1`. The sign-in screen then asks for a name only. This never works on a public server.

## Put it online

The game needs a server that stays on, so GitHub Pages is not enough. These free services work together:

1. **Database:** create a project on [Neon](https://neon.tech) and copy its connection string.
2. **Google sign-in:** in the [Google Cloud console](https://console.cloud.google.com), create an OAuth client of the type *Web application*. Add the address of your server under *Authorized JavaScript origins*, and copy the Client ID. It is not a secret.
3. **Server:** on [Render](https://render.com), choose *New*, then *Blueprint*, and pick this repository. The file `render.yaml` sets everything up. Paste the two values when Render asks for them.

| Setting | What it is | If it is empty |
| :- | :- | :- |
| `DATABASE_URL` | The connection string of the database | A small database in the folder `data` |
| `GOOGLE_CLIENT_ID` | The Client ID from Google Cloud | Nobody can sign in. Guests can still play. |
| `SESSION_SECRET` | A long random text that protects the sign-in cookie | At home, a new one is made at every start. Online, the server refuses to start. |

The tables are created when the server starts. A free Render server sleeps after 15 minutes without visitors and needs about a minute to wake up.

## How it is built

The most important idea: **the rules know nothing about the picture.** They are ordinary JavaScript in the folder `shared`, and they only tell what happened ("this cell was destroyed here"). The browser turns that into light and sound. The server runs exactly the same files without a screen, and so do the tests.

```mermaid
flowchart LR
  subgraph Browser
    UI["Screens and HUD<br>HTML, CSS"]
    View["Picture and sound<br>Three.js, WebGL2, Web Audio"]
    Copy["Replica<br>a copy of the round"]
  end
  subgraph Server["Server, Node.js"]
    API["Accounts and leaderboards<br>Express"]
    Rooms["Rooms and matches<br>Socket.IO"]
    Rules["The real round<br>shared rules"]
  end
  DB[("PostgreSQL")]
  Google["Google sign-in"]
  UI -->|"HTTPS"| API
  Copy -->|"keys and turns, 30 times a second"| Rooms
  Rooms -->|"the round, 20 times a second"| Copy
  Copy --> View
  Rooms --> Rules
  API --> DB
  Rooms -->|"results"| DB
  API --> Google
```

- **No image or sound files.** Every surface is painted by shaders while the game loads, every body is built from shapes in code, and all sound is made live.
- **One draw call for each kind of cell**, so a crowd of eighty costs almost nothing.
- **Sharpness follows the computer.** If it cannot keep up, the game draws fewer pixels, and more when there is room.

## How the online part works

Messages between two homes need time, often 50 to 200 milliseconds. These ideas hide it:

| Idea | What it does | Where |
| :- | :- | :- |
| **The server decides** | Browsers send only keys and turns. Health, hits, skills and results are counted on the server, so nobody can give themselves more. | `server/match.js` |
| **Prediction** | Your own cell moves and attacks at once. When the server's answer arrives, the browser starts from that place and repeats the moves after it. Small differences are smoothed away. | `shared/replica.js` |
| **Interpolation** | Everything else is shown a tenth of a second in the past, between two messages, so it glides instead of jumping. | `shared/replica.js` |
| **Fair hits** | The server remembers where every body was during the last half second. A hit is checked against the place where *you* saw the enemy. | `shared/round.js` |
| **Small messages** | A snapshot is binary and rounded to what the eye can see. A 3 against 3 match needs about 11 KB per second for each player. | `shared/wire.js` |
| **A time budget** | Nobody can move for more time than has really passed, even if their browser says so. | `server/match.js` |
| **Coming back** | If the connection breaks or the page is loaded again, you return to your seat. While you are away nothing can hurt you. After 30 seconds a robot takes over, and the match does not count for the leaderboard. | `server/rooms.js` |
| **Robots** | They fill empty places and send the same keys and turns as a person. They cannot do anything that a player cannot do. | `shared/robot.js` |

![A Plasmin Slash flies through an artery that is closing](docs/slash.jpg)

## Database

```mermaid
erDiagram
  players ||--o{ match_players : "plays in"
  players ||--o{ solo_runs : "finishes"
  matches ||--|{ rounds : "has two"
  matches ||--|{ match_players : "has"
  players {
    bigint id PK
    text google_id UK
    text nickname UK
    jsonb settings
    boolean left_main
  }
  matches {
    bigint id PK
    text room_code
    smallint team_size
    smallint level
    text winner
    boolean counted
    integer seconds
  }
  rounds {
    bigint match_id PK
    smallint round PK
    text angel_team
    boolean held
    smallint cap_left
    real blockage
    real lasted
  }
  match_players {
    bigint id PK
    bigint match_id FK
    bigint player_id FK
    text name
    text team
    boolean robot
    integer kills
    integer takedowns
    integer strands_cut
    integer strands_spun
  }
  solo_runs {
    bigint id PK
    bigint player_id FK
    smallint level
    boolean held
    real blockage
  }
```

A finished match is saved in one transaction: all of its rows, or none. The online leaderboard counts match wins, and rounds won as Angels and as Devils. The solo leaderboard shows the lowest final blockage on each level. The commands are in `server/schema.sql` and `server/results.js`.

## Safety and privacy

- **No passwords.** Google checks who you are. The server checks Google's signature and stores only a number for the account and the nickname, never the real name or email address.
- **Your data is yours.** *Delete my account* removes the account and its solo results, and replaces the name in old matches.
- **SQL values are always sent apart from the command**, so a name cannot become a command.
- **Names are shown as plain text**, so a name cannot become code on another player's page. A content security policy blocks foreign scripts as well.
- **Solo results are checked.** They come from the browser, so the server accepts them only if enough time has passed and the numbers fit the rules. This stops simple cheating, not every kind.
- **Limits** on messages and requests stop one person from flooding the server.

## Project files

```text
shared/            The rules. They run in the browser, on the server and in the tests.
  config.js          Every number of the game. Start here to change it.
  round.js           One round: Phase 1, the tear, Phase 2
  tube.js            The shape of the artery
  swimmer.js         A player's body: swimming, dashing, health
  angel.js devil.js  The skills of both sides
  cells.js           The computer's Devil cells
  strands.js heart.js robot.js numbers.js vec3.js
  wire.js            The binary messages
  replica.js         The browser's copy of an online round
server/
  index.js           Starts everything
  rooms.js           Rooms, codes, and every player's messages
  match.js           One online match
  accounts.js        Sign-in, nicknames, settings
  results.js         Saving results, and the leaderboards
  db.js schema.sql   The database
  config.js          Settings from the environment
public/
  index.html css/ fonts/
  js/
    main.js            Loading and the loop
    game.js            Moves between screens, draws the round
    online.js          The connection and the online match
    screens.js         Rooms, results, leaderboards, account, settings
    hud.js happenings.js skills.js input.js account.js audio.js
    artery.js devils.js others.js body.js attacks.js strands.js effects.js
    shaders.js materials.js   All GLSL code
    story.js people.js        The cutscenes
tests/             Automatic tests, and robots that check the balance
render.yaml        How Render runs the server
start.bat          Starts the game on a Windows computer
```

## Testing

```bash
npm test           # 29 tests, about a minute and a half
npm run balance    # robots play hundreds of rounds
```

| File | What it checks |
| :- | :- |
| `rules.test.js` | The rules of one round, both sides and every skill they depend on |
| `wire.test.js` | Every message arrives as it was sent, and broken ones are refused |
| `network.test.js` | Whole matches over a pretend internet with delays: smooth movement, cheating with time, falling out and coming back |
| `server.test.js` | The real server with a real database: accounts, forged cookies, impossible results, a full match, the leaderboard |

GitHub runs them after every change (see `.github/workflows/tests.yml`).

**Balance.** Two equal robots played 24 rounds for each line. A round is short, so a small lead for one side is fine: every match has two rounds with swapped sides.

| Angels win the round | Unstable Angina | NSTEMI | Widowmaker | Left Main |
| :- | :- | :- | :- | :- |
| 1 against 1 | 100% | 92% | 17% | 4% |
| 2 against 2 | 100% | 96% | 63% | 21% |
| 3 against 3 | 100% | 96% | 50% | 29% |

**Speed.** One 3 against 3 match needs about 5 milliseconds of processor time per second on the server. In the browser, everything except drawing takes about half a millisecond for each picture.

## Problems and fixes

| Problem | Fix |
| :- | :- |
| "Connecting" takes a long time | A free server sleeps when nobody plays. Wait up to a minute. |
| The mouse does not turn the view | Press Esc, then click **Resume**. |
| "Connection lost. Trying again..." | Keep the page open. You return to your seat by yourself. |
| The game is slow | Set **Graphics** to Low under **Controls**, close other tabs, and plug in the laptop. |
| "This browser cannot run the game" | Update the browser, and turn on hardware acceleration in its settings. |

Phones and tablets are not supported, because the game needs a mouse and a keyboard.

## What is real and what is not

Angel and Devil cells are not real, and some science was changed for fun. The plaque, the fibrous cap, the clot made of platelets and fibrin, plasmin, nitric oxide, the balloon and the stent are real. This game is not medical advice.

## Credits and licenses

- **Game idea, story, rules and design decisions:** Zandrew I. Morano
- **Three.js, Express, Socket.IO, node-postgres:** MIT license. **PGlite, Google Auth Library:** Apache 2.0 license
- **Sofia Sans Extra Condensed** and **Newsreader** fonts: SIL Open Font License 1.1, in `public/fonts/`

The solo game began as [Plaque: Race to 100](https://github.com/ZforZan/plaque-race-to-100), an individual lab project.

All people in the game are fictional.

Members:

Zandrew I. Morano - Game Coneptualizer
