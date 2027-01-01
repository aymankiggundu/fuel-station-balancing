# SHIFTS

A fuel-station shift close-out app. The React client uses a Node.js API, shared balancing rules, and JSON repositories for persistent account and station data.

## Run locally

Requires Node.js 20.19+ or 22.12+ for Vite 8.

```sh
npm install
npm run dev
```

Open <http://localhost:5173>. `npm run dev` starts the API and Vite together. Build and run the production server with `npm run build && npm start`. Run checks with `npm test`, `npm run lint`, and `npm run build`.

## Architecture

- `src/` contains the React application and UI components.
- `shared/balancing.js` owns the amount parser, sales/reconciliation calculations, and initial station data used by both client and server.
- `server/http/` maps HTTP requests to application services.
- `server/application/` owns authentication, state updates, and shift lifecycle rules.
- `server/infrastructure/` persists account sessions and per-site station state atomically under `server/data/`.
- `src/services/shiftReportCsv.js` creates the accounting handoff CSV.
- `test/` exercises shift lifecycle, validation, and report exports.

Create an account with a name, email, password, and site location, then sign in. Passwords are stored as scrypt hashes; sessions use server-validated, HttpOnly, SameSite cookies and remain valid for 30 days. Station state is separated by normalized site location, so accounts at the same site share its shift workspace. Sign out revokes the active session.

The API provides `POST /api/auth/signup`, `POST /api/auth/signin`, `POST /api/auth/signout`, `GET /api/auth/profile`, `GET /api/state`, `PUT /api/state`, `POST /api/shifts/close`, `POST /api/shifts/start`, and `GET /api/health`. All station and shift routes require an authenticated session. Ordinary state updates cannot alter server-managed shift status or history. Closing archives a shift; starting is only allowed after close, carries each nozzle's prior closing meter into both new opening and closing values, and resets shift-only adjustments and cashless transactions.

## Shift workflow

Enter all nozzles in the station meter table, set each nozzle's opening/closing meters and price, then assign it to an attendant. Use the remove control beside an attendant to remove that person from the active roster and future shifts. The attendant remains preserved in every previously closed shift snapshot. Assigning an attendant to a pump group applies to all of its nozzles. Individual nozzle assignments remain editable and can override the group assignment. Nozzles in the same group (for example, PMS 1 and AGO 1 in Pump 01) roll up as one pump. Group assignments persist between shifts.

Each nozzle's sales are `(closing meter - opening meter) * price per litre`. Cash demanded is sales minus drops, plus fuel-card sales less top-ups, minus assigned cashless payments, credit invoices, and other expenses. Count cash by denomination or with an arithmetic expression; the app reconciles whole shillings.

## Shift report export

After closing a shift, select **CSV** or **Excel workbook** on the close-out summary or from Shift history. The CSV remains a flat transaction ledger with `record_type` and `account` mapping columns. The XLSX workbook separates `Meter Readings`, `Attendant Balances`, `Adjustments & Invoices`, `Cash Counts`, `Cashless`, and `Shift Summary`; attendant shortage and excess columns sit beside each attendant's name. Historical shifts can be opened as snapshots. Only the account that closed a shift can edit its archive; other site accounts have read-only access.

## Imports

Cashless CSV columns: `id` (or `transaction_id`/`reference`), `amount` (or `value`), and optionally `provider` (or `network`/`method`). Existing transaction IDs are skipped case-insensitively. Search by transaction ID or last four digits, then assign to an attendant. Missing payments can be entered manually; choose **Other** to supply a provider name.

Download the fuel-card template from **Fuel card sales**. Its CSV columns, in order, are `amount,type,name`. `type` should contain `sale` or `topup`; `name` must match an attendant's full name or ID. Importing a category replaces that category's total for matching attendants, preventing repeated uploads from double-counting. Legacy headers `employee,type,amount` are also accepted.

## Docker deployment

```bash
cd /var/www/shifts
cp .env.example .env
nano .env
chmod 600 .env
npm run docker:up
npm run docker:logs
```

Set `POSTGRES_PASSWORD` in `.env` before starting. Compose binds PostgreSQL to `127.0.0.1:5433` and SHIFTS to `127.0.0.1:5173`. Docker migration runs automatically before the app starts. Existing PostgreSQL services on `5432` are not changed.

Verify the containers and ports:

```bash
docker compose ps
sudo ss -ltnp | grep -E '5173|5433'
curl -fsS http://127.0.0.1:5173/api/health
```

Configure Nginx later to proxy `https://shifts.thebasementtech.online` to `http://127.0.0.1:5173`.

## Data and deployment

Local development uses JSON repositories by default. Set `DATABASE_URL` or `PGHOST` to enable PostgreSQL. PostgreSQL stores auth and station documents in the `app_documents` table as JSONB, keyed separately by auth scope and site location.

```sh
cp .env.example .env
npm run migrate
npm run build
npm start
```

Example PostgreSQL variables:

```dotenv
PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=shifts
PGUSER=Ayman
PGPASSWORD=<database-password>
PGSSL=false
COOKIE_SECURE=true
HOST=127.0.0.1
PORT=5173
```

On a server, configure `DATABASE_URL` or the `PG*` variables in the process manager environment rather than placing `.env` in git. Run `npm run migrate` once before starting the app, and verify listening ports with `ss -ltnp` before selecting the application port. Set `PORT` to an unused port and configure Nginx or the existing reverse proxy for `shifts.thebasementtech.online`.

The API binds to `127.0.0.1` by default; set `HOST=0.0.0.0` only when a reverse proxy requires direct network binding. Accounts currently have equal access to their site's workspace; role permissions, backups, robust CSV parsing, and audit controls are still needed before audited financial close-out.
