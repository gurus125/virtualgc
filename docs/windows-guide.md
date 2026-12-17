# Run Game Slot on your Windows PC (free)

## One-time setup (about 30 minutes)

**1. Install two programs**
- **Node.js**: https://nodejs.org → download the **LTS** version → install (click Next, Next…).
- **Docker Desktop**: https://www.docker.com/products/docker-desktop/ → install → restart the PC if asked → open Docker Desktop once and wait until it says it is running.

**2. Download this project**
- On GitHub, open the `virtualgc` repository → green **Code** button → **Download ZIP**.
- Unzip it somewhere easy, for example `C:\GameSlot`.

**3. Get your free video key (LiveKit)**
- Go to https://cloud.livekit.io and sign up.
- Create a project → **Settings → API Keys** → create a key.
- Keep that page open. You need: the **URL** (starts with `wss://`), the **API Key** and the **API Secret**.

**4. Get a Gmail app password (for login emails)**
- Your Gmail must have **2-Step Verification** on.
- Go to https://myaccount.google.com/apppasswords → name it `Game Slot` → copy the 16-letter password.

**5. Run setup**
- In the project folder, double-click **`setup.bat`**.
- Paste the answers it asks for. Choose a host password (10+ characters).
- Wait until it says **Setup finished!**

## Every play day

1. Open **Docker Desktop** and wait until it is running.
2. Double-click **`start.bat`**. A window shows:
   - **Link for candidates**: send this to the players. *(It changes every time you start.)*
   - **Host page**: opens by itself. Log in with your host email and password.
   - **OBS URL**: the same every day.
3. Keep that window open while you play. Close it when you are done.

**First time only, after starting:**
- On the host page, go to **Settings** → type a **Registration code** (e.g. `GAME2026`) → **Save**. Give this code to your staff.
- Set up OBS once with the OBS URL. Steps are in [host-setup.md](host-setup.md).

## If something goes wrong

| Message | What to do |
|---|---|
| "Node.js is not installed" | Install Node.js (step 1), then try again. |
| "Docker Desktop is not running" | Open Docker Desktop, wait, try again. |
| "Setup has not been done yet" | Double-click `setup.bat` first. |
| Candidates don't get the email | Check spam. Run `setup.bat` again and re-enter the Gmail app password. |
| "The public link stopped" | Close the window and double-click `start.bat` again. Send the new link. |

To change any answer later (password, keys, Gmail), just run `setup.bat` again.
