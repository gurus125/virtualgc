# Host setup guide (Windows PC)

What you need: the game, **OBS Studio** (version 30 or newer, includes OBS Virtual Camera), **Chrome or Edge**, and **headphones** with a microphone.

The idea: the game thinks a webcam is connected. That "webcam" is OBS Virtual Camera, and OBS shows the candidate's phone camera from a hidden web page.

## One-time setup

### 1. Get the OBS URL

1. Log in at `https://<your-domain>/host/login`.
2. Go to **Settings → OBS virtual webcam**.
3. Choose **Size** (1280×720 is the default; use what the game expects) and **Mirror image** if the game expects a mirrored picture.
4. Click **Copy**. Keep this URL secret: anyone with it can see the candidate's camera. If it leaks, click **Regenerate secret URL** and paste the new URL into OBS.

### 2. Add it to OBS

1. Open OBS. In **Sources**, click **+** and choose **Browser**. Name it "Candidate camera".
2. Paste the URL into **URL**.
3. Set **Width 1280** and **Height 720** (or the size you chose).
4. **Untick "Control audio via OBS"**. The feed page is silent anyway; this avoids echo.
5. **Untick "Shutdown source when not visible"**. Otherwise the camera stops when you switch scenes.
6. Click **OK**. Right-click the source → **Transform → Fit to screen** so it fills the canvas.
7. In OBS **Settings → Video**, set Base and Output resolution to the same size (e.g. 1280×720).

When nobody is playing, the source is black (or your placeholder image from Settings). It switches to each new candidate automatically. You never need to touch OBS between candidates.

### 3. Start the virtual camera

1. In OBS, click **Start Virtual Camera** (bottom right, under Controls).
2. Open the game and choose **OBS Virtual Camera** as the webcam.
3. Leave OBS running the whole time.

> Tip: OBS → Settings → General → tick "Start virtual camera on startup" if you restart often.

### 4. Game window mode

Set the game to **Windowed** or **Borderless window** mode. Browsers cannot capture games in exclusive full-screen mode; candidates would see a black screen.

## Every session day

1. Start OBS and **Start Virtual Camera**. Start the game in windowed or borderless mode.
2. Open `https://<your-domain>/host` in **Chrome or Edge** and log in.
3. Click **Share game screen** and pick the **game window** (the "Window" tab), then **Share**. A preview and a green "Sharing" light appear.
   - You only share once; it stays on for every candidate.
   - If sharing stops (you clicked "Stop sharing" or the game closed), a red warning appears with **Restart sharing**.
   - If candidates see lag, choose **480p** or **15–24 fps** and click **Change / re-share**.
4. Put on **headphones**, click **Mic off** to turn it **on** (or tick **Push-to-talk** and hold **Space** to talk).
5. Click **Click to enable candidate audio** if that button appears (browsers need one click before playing sound).
6. Set the **Registration code** in Settings and give it to the game staff.

## Running candidates

- People who press **Join game** wait in the **Queue** list. You get a sound and a notification for each new person.
- When the slot is free, the next person is called automatically. They have 60 seconds (configurable) to tap **I'm ready**, or they are skipped as a no-show.
- During a session you see their camera on **Candidate camera**, talk to them, and tap the quick buttons (**Look up**, **Look left**…) to show a big yellow instruction on their phone.
- **End session**: finish normally; the next person is called.
- **Skip**: pass this person; they go to the back of the line.
- **Kick**: remove them; they are not put back in line.
- **+2 min**: more time. They are warned 60 seconds before the limit.
- **Pause intake**: stop calling new people (breaks). **Start next** calls the next person even while paused.
- Queue row buttons: **↑** move up, **⤓** send to the back, **✕** remove, **⛔** ban.
- **History** shows every session with duration and end reason; add a note and score, and export CSV.
- **Candidates** lets you approve, ban, unban or delete people.

## Troubleshooting

| Problem | Fix |
|---|---|
| Game shows black or "no camera" | Is **Start Virtual Camera** on? Is **OBS Virtual Camera** chosen in the game? Restart the game after starting the virtual camera. |
| OBS source stays black during a session | Right-click the source → **Refresh**. Check the URL has the current token (Settings). Is the candidate's camera visible on the dashboard? |
| Candidate sees a black game screen | Game is in exclusive full-screen. Switch to windowed/borderless and re-share. |
| Candidate hears an echo | Wear headphones. Make sure OBS isn't capturing desktop audio into the game. |
| Candidate's video is mirrored the wrong way in the game | Add or remove `&mirror=1` in the OBS URL (Settings → Mirror image). |
| Picture is cropped | The feed fills the frame (crop, no black bars). Match the OBS URL size to what the game expects. |
