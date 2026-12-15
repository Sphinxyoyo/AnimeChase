# Anime Chase

A chase quiz show for a host, up to four contestants, a chaser and an audience screen.
Everyone joins from their own device with a link. No accounts are needed.

## How access works

| Who | Link | What they get |
| --- | --- | --- |
| You (host) | `/#host` | Everything, behind a password. The only place questions and answers are ever sent. |
| Contestants 1 to 4 | `/#c1` to `/#c4` | The player screen on their turn (and in the final chase while still in), the audience screen the rest of the time. |
| Chaser | `/#chaser` | The chaser screen. |
| Audience, and the screen you record | `/#audience` | The broadcast view. |

The server only sends the other screens what they are allowed to show. The correct answer, the chaser's pick and the player's pick are sent only after you reveal them, so nobody can look them up by opening their browser tools.

Inside the host console there is a "Links to send" panel with all of these links ready to copy.

## Run it on your own computer

1. Install Node.js 18 or newer from nodejs.org.
2. In this folder run: `node server.js`
3. Open `http://localhost:3000/#host`. The password is printed in the terminal.
   To choose your own, set it first:
   - Mac or Linux: `HOST_PASSWORD=mypassword node server.js`
   - Windows PowerShell: `$env:HOST_PASSWORD="mypassword"; node server.js`

People on the same Wi-Fi can join using the address printed under "Same Wi-Fi".

## Let your crew join from anywhere

**Fastest: a tunnel from your computer.** Keep `node server.js` running, then run a tunnel tool in a second window, for example Cloudflare Tunnel:

`cloudflared tunnel --url http://localhost:3000`

It prints a public `https://...` address. Open `https://that-address/#host` yourself, then copy the links from the "Links to send" panel. Your computer must stay on during the show.

**A real website that stays up.** Any host that runs Node works. With Render (free plan):

1. Put this folder in a GitHub repository.
2. On render.com choose New, then Web Service, and pick the repository.
3. Runtime: Node. Build command: leave empty (or `npm install`). Start command: `node server.js`.
4. Add an environment variable `HOST_PASSWORD` with your password.
5. Open the address Render gives you, add `/#host` and log in.

Free plans usually sleep when idle and may lose saved progress on restart, so open the site a few minutes before filming.

## Running a game

- Contestant table: edit names and money, start a Cash Builder or Head-to-Head for a contestant, or start the Final Chase.
- Pictures: tap the round "+" next to a contestant or the chaser on the contestant table and choose a photo. It is cropped to a circle and shown on every screen. The red cross removes it.
- Head-to-Head board: 7 rows. Higher offer on row 2, cash builder amount on row 3, lower offer on row 4, Home at the bottom. The chaser starts off the board and enters on the top row with his first correct answer.
- Offers: the higher and lower offers stay hidden ("?") until you press "Reveal on board" next to each one. The ± button turns the lower offer into a minus, which shows in red.
- Head-to-Head order: Reveal player pick, then Reveal correct answer, then Reveal chaser pick.
- In the Final Chase a contestant can tap their own name to call it. You can also tap names yourself.
- Cash Builder and Final Chase shortcuts on the host screen: C correct, X incorrect, Space start or pause.
- The game is saved to `data/state.json` and picks up where it left off after a restart.
- Press F on the audience screen for fullscreen when recording.

## Notes

- The server has no dependencies. Everything is in `server.js` and `public/index.html`.
- Contestant links are not secret. They carry no controls beyond calling their own name in the final chase.
- Only share the host link and password with yourself.
