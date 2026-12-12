# ReFind – Smart Lost & Found Platform

COSC 412 / COSC 485 team project (American University of Bahrain). Students report lost and found items, ReFind matches them automatically, and campus security releases each item to its owner after the owner answers private verification questions.

- **Database:** MongoDB 7 (local replica set in Docker) or MongoDB Atlas
- **Back end:** Python 3.12, FastAPI, Beanie (async PyMongo), APScheduler
- **Front end:** React 19, TypeScript, Vite, Tailwind/shadcn, Orval-generated API client

---

## 1. Software to install

Install these first. The versions are the ones the project was built and tested with; newer minor versions should also work.

| Tool | Version | Download | Needed for |
| --- | --- | --- | --- |
| Git | 2.40 or later | https://git-scm.com/downloads | Getting the code |
| Docker Desktop | 4.30 or later (Docker Engine 26+, Compose v2) | https://www.docker.com/products/docker-desktop/ | Local MongoDB 7 and MailHog (skip if you use Atlas only) |
| Python | 3.12 or later (final tests ran on 3.14) | https://www.python.org/downloads/ | Back end, set-up scripts, tests |
| Node.js | 22 LTS (includes npm 10) | https://nodejs.org/en/download | Front end |
| MongoDB Shell (mongosh) | 2.x | https://www.mongodb.com/try/download/shell | Running the scripts in `db/` (optional) |
| MongoDB Database Tools | 100.x | https://www.mongodb.com/try/download/database-tools | `mongodump`/`mongorestore` for backups (optional: the scripts fall back to a Docker container) |
| MongoDB Compass | 1.4x | https://www.mongodb.com/try/download/compass | Browsing the data (optional) |
| MongoDB Atlas account | Free M0 cluster | https://www.mongodb.com/cloud/atlas/register | Only if you run against Atlas instead of Docker |

**Windows:** run every command below in a WSL 2 terminal (Ubuntu), and in Docker Desktop turn on *Settings → Resources → WSL integration* for your distribution. Install Python and Node inside WSL (`sudo apt install python3.12 python3.12-venv`, and Node from https://nodejs.org or `nvm`).

Check the installs:

```bash
git --version
docker --version && docker compose version
python3 --version        # 3.12.x
node --version           # v22.x
npm --version
```

## 2. Get the code and create `.env`

```bash
git clone https://github.com/raddeadman/refind.git
cd refind
cp .env.example .env
```

Open `.env` and change **every** `change-me` value: the MongoDB passwords and `JWT_SECRET` (use a long random string, e.g. the output of `python3 -c "import secrets; print(secrets.token_urlsafe(48))"`). `.env` is git-ignored: never commit it.

## 3. Start the database

Choose **one** of the two options.

### Option A – local MongoDB in Docker (recommended for development)

```bash
docker compose up -d
docker compose ps          # wait until refind-mongo shows "healthy" (about 20 s)
```

This starts MongoDB 7.0 as a single-node replica set `rs0` (needed for transactions), listening on `localhost:27017` only, and MailHog for verification emails (inbox at http://localhost:8025).

### Option B – MongoDB Atlas

1. Create a free **M0** cluster in Atlas.
2. *Network Access* → add your current IP address.
3. *Database Access* → add these database users (*Specific Privileges*):

   | User | Roles | Used by |
   | --- | --- | --- |
   | `refindApp` | `readWrite@refind`, `readWrite@refind_test` | The API and the tests |
   | `refindAdmin` | `dbAdmin@refind`, `readWrite@refind`, `dbAdmin@refind_test`, `readWrite@refind_test` | `setup_db` and `seed` only |
   | `refindReports` | `read@refind`, `readWrite@refind_dw` | The warehouse script |
   | `refindBackup` | `read@refind`, `readWrite@refind_restore` | Backups |

4. In `.env`, add `MONGO_URI` (it is not in `.env.example`, because only Atlas needs it) and set it to the **refindAdmin** connection string from *Connect → Drivers*, keeping the query string, e.g.
   `MONGO_URI=mongodb+srv://refindAdmin:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`
   and add `MONGO_BACKUP_URI=mongodb+srv://refindBackup:<password>@<cluster>.mongodb.net/` (also Atlas-only, not in `.env.example`).

When `MONGO_URI` is set it replaces the local connection, and `setup_db` skips account creation because Atlas manages the accounts. After step 4 below, switch `MONGO_URI` to the **refindApp** user so that the API and tests run with least privilege. (If the tests run as an admin user, the test that checks the API account cannot remove validators will fail and strip the `refind_test.users` validator; re-run `setup_db` to restore it.)

## 4. Set up the back end

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements-dev.txt

cd backend
../.venv/bin/python -m scripts.setup_db       # accounts (local only) + $jsonSchema validators; safe to re-run
../.venv/bin/python -m scripts.seed --reset   # 15 categories, 150 users, 600 items, matches, claims
```

`setup_db` creates the four least-privilege accounts (local only) and installs a strict validator on every collection. `seed` refuses to overwrite existing data unless you pass `--reset`.

## 5. Run the API

```bash
cd backend
../.venv/bin/uvicorn app.main:app --reload
```

- Swagger UI with 45 endpoints (the API has 47; the two Google sign-in redirects are hidden from the docs): http://localhost:8000/docs
- Indexes are created on start-up; the archive job runs daily at 03:00 (`ENABLE_SCHEDULER=true`).

## 6. Run the front end

In a second terminal:

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173  (/api is proxied to the API on :8000)
```

After any change to the API, regenerate the typed client: `npm run api`.

## 7. Log in

All seeded accounts use the password `Password123!`.

| Role | Email |
| --- | --- |
| Admin | `admin@aubh.edu.bh` |
| Officer (campus security) | `officer1@aubh.edu.bh` … `officer4@aubh.edu.bh` |
| Student | `student001@aubh.edu.bh` (and onward) |

New sign-ups must use an `@aubh.edu.bh` address. With the local stack, the verification email arrives in MailHog at http://localhost:8025. Five failed logins in 15 minutes from one account and IP return HTTP 429.

**Google sign-in (optional):** create an *OAuth client ID* (Web application) in Google Cloud Console with the redirect URI `http://localhost:5173/api/auth/google/callback`, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`, and restart the API.

## 8. Run the tests

```bash
cd backend
../.venv/bin/python -m pytest              # 242 tests, against the refind_test database
```

The tests run through the real API against a real MongoDB database (`refind_test`), so the database from step 3 must be running. They are skipped if MongoDB cannot be reached.

## 9. Database scripts, backup and restore

Details are in [`db/README.md`](db/README.md). In short:

```bash
URI="mongodb://refindApp:<MONGO_APP_PASSWORD>@localhost:27017/refind?authSource=refind&directConnection=true"
mongosh "$URI" db/crud_demo.js           # CRUD demonstration
mongosh "$URI" db/explain_indexes.js     # index evidence with explain("executionStats")
mongosh "$URI" db/warehouse_fact.js      # monthly fact table and return rate

db/backup_restore.sh                     # dump refind, restore into refind_restore, compare counts
db/nightly_backup.sh --cron-line         # print the crontab line (02:30 every night)
crontab -e                               # paste that line to schedule the nightly backup
```

The backup scripts use `MONGO_BACKUP_URI` for Atlas and the Docker database otherwise. If the MongoDB Database Tools are not installed, they run inside a `mongo:7.0` container.

## 10. Project layout

```
backend/app/
  models/            Beanie documents, one per collection
  db_validators.py   $jsonSchema rules applied by setup_db
  db.py              client, init_beanie, run_in_transaction()
  security.py        bcrypt, JWT
  deps.py            authentication and role checks (RBAC)
  services/          all database writes, each with an audit entry
  routers/           HTTP endpoints
backend/scripts/     setup_db, seed, export scripts
backend/tests/       pytest integration tests
frontend/src/
  api/generated/     Orval hooks and types (never edit by hand)
  pages/             one file per screen
db/                  mock data, query scripts, backup scripts and their output
docs/evidence/       captured test and backup output
```

## 11. Troubleshooting

| Problem | Fix |
| --- | --- |
| `refind-mongo` never becomes healthy | `docker compose logs mongo`; if you changed `MONGO_ROOT_PASSWORD` after the first start, run `docker compose down -v` and start again (this deletes the local data). |
| `Authentication failed` from `setup_db` | The passwords in `.env` must match those used when the container was first created. |
| Atlas: `connection timed out` | Add your current IP under *Network Access*. |
| Atlas: `user is not allowed to do action` | `setup_db`/`seed` need the `refindAdmin` URI; the API and tests use `refindApp`. |
| Front end shows network errors | Make sure the API is running on port 8000. |
