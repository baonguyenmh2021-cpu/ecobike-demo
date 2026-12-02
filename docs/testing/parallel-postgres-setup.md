# PostgreSQL test setup for My and Hằng (Windows PowerShell)

Use this guide in each agent's **own worktree**. The existing `ecobike_db` is development data: never run the schema, seed, fixtures, or mutation tests against it. My uses a database named `ecobike_test_codex_my_*`; Hằng uses `ecobike_test_codex_hang_*`. Do not share one test database between running agents.

The repository uses `database/migrations/001_schema.sql` and `database/seeds/development/001_seed_demo.sql`. They are applied **once** to a newly created empty test database. The schema refuses an already populated `public` schema; the seed refuses an already seeded database. Do not retry them on an existing database.

## 1. Check PostgreSQL and enter the existing local password

Run from the repository root in PowerShell. Change only `$agent` to `my` or `hang`. This creates a unique database name; keep the name for the backend and browser test steps.

```powershell
$agent = 'my' # Hằng: 'hang'
if ($agent -notin @('my', 'hang')) { throw 'Choose my or hang' }
$dbName = "ecobike_test_codex_${agent}_$(Get-Date -Format yyyyMMddHHmmss)"
$pgBin = 'C:\Program Files\PostgreSQL\18\bin'
$psql = Join-Path $pgBin 'psql.exe'
$createdb = Join-Path $pgBin 'createdb.exe'
if (-not (Test-Path -LiteralPath $psql) -or -not (Test-Path -LiteralPath $createdb)) {
  throw 'Find the installed PostgreSQL bin directory and update $pgBin'
}
& (Join-Path $pgBin 'pg_isready.exe') -h 127.0.0.1 -p 5432
if ($LASTEXITCODE -ne 0) { throw 'Local PostgreSQL is not accepting connections' }
$securePassword = Read-Host 'Existing local PostgreSQL postgres password' -AsSecureString
$env:PGPASSWORD = [System.Net.NetworkCredential]::new('postgres', $securePassword).Password
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '5432'
$env:DB_USER = 'postgres'
$env:DB_NAME = $dbName
$env:DB_PASSWORD = $env:PGPASSWORD
$env:DB_SSL = 'false'
Write-Output "Test database: $dbName"
```

The password prompt hides input. The password exists only in this PowerShell process and its child processes; it is not printed by these commands. Use the existing local PostgreSQL password. **Do not change the shared `postgres` role password**, put it in a command line, chat, PR, log, or tracked file. If the password is unavailable, request it through the owner's private local setup and mark database testing blocked until then.

## 2. Create and initialize the new test database

Keep using the same PowerShell window. These commands intentionally stop if the generated name already exists. Check each exit code before the next write.

```powershell
if ($dbName -notmatch '^ecobike_test_codex_(my|hang)_[a-z0-9_]+$') { throw 'Unsafe database name' }
$exists = & $psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -X -w -Atc "SELECT 1 FROM pg_database WHERE datname = '$dbName'"
if ($LASTEXITCODE -ne 0) { throw 'Could not verify database name' }
if ($exists -eq '1') { throw 'Database already exists; do not reseed it. Choose a new test name.' }
& $createdb -h 127.0.0.1 -p 5432 -U postgres -w $dbName
if ($LASTEXITCODE -ne 0) { throw 'Test database creation failed' }
$actualDb = & $psql -h 127.0.0.1 -p 5432 -U postgres -d $dbName -X -w -Atc 'SELECT current_database()'
if ($LASTEXITCODE -ne 0 -or $actualDb -ne $dbName) { throw 'Connected to the wrong database' }
$schemaFile = (Resolve-Path -LiteralPath 'database/migrations/001_schema.sql').Path
$seedFile = (Resolve-Path -LiteralPath 'database/seeds/development/001_seed_demo.sql').Path
& $psql -h 127.0.0.1 -p 5432 -U postgres -d $dbName -X -w -v ON_ERROR_STOP=1 -f $schemaFile
if ($LASTEXITCODE -ne 0) { throw 'Schema failed; stop and inspect the new test database' }
& $psql -h 127.0.0.1 -p 5432 -U postgres -d $dbName -X -w -v ON_ERROR_STOP=1 -f $seedFile
if ($LASTEXITCODE -ne 0) { throw 'Seed failed; stop and inspect the new test database' }
$tableCount = & $psql -h 127.0.0.1 -p 5432 -U postgres -d $dbName -X -w -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'"
if ($LASTEXITCODE -ne 0 -or $tableCount -ne '57') { throw "Expected 57 baseline tables; got $tableCount" }
Write-Output "Verified $actualDb with $tableCount public tables"
```

## 3. Run backend tests

In the same PowerShell window, from the repository root:

```powershell
npm.cmd run test:backend
if ($LASTEXITCODE -ne 0) { throw 'Backend regression failed' }
```

If dependencies are absent, inspect the repository's lockfile and package scripts before running `npm.cmd ci`. Do not execute unreviewed lifecycle hooks.

Then start the backend in this **same** terminal, so it keeps the verified `DB_*` settings:

```powershell
$env:PORT = if ($agent -eq 'my') { '3011' } else { '3012' }
npm.cmd run dev:backend
```

A local `backend/.env` copied from `backend/.env.example` is also supported for a later backend session, but change its default `DB_NAME=ecobike_db` to the verified test database and enter `DB_PASSWORD` privately. `.env` is ignored by Git. Do not paste its contents into tool output or commit it. The test runner needs `DB_NAME` and other `DB_*` values exported in its own shell even when `backend/.env` exists, because some tests check the environment before loading the application.

## 4. Run the browser against that same database

Use separate terminals. Start the backend with the same `DB_*` values, then check `http://127.0.0.1:3011/api/health/database` (My) or port `3012` (Hằng). Its `database.database` field must equal `$dbName`. Start Vite with `ECOBIKE_API_PROXY_TARGET` pointed at that backend and an agent-specific port: `5181` for My, `5182` for Hằng. The Vite default port is `5175`, so pass the chosen port on the CLI.

```powershell
# My frontend terminal; Hằng uses 3012 and 5182.
$env:ECOBIKE_API_PROXY_TARGET = 'http://127.0.0.1:3011'
npm.cmd run dev --workspace frontend -- --port 5181
```

In a **new** E2E terminal, enter the **existing** test database name shown in step 1. Do not regenerate a database name. Export the same connection values and run:

```powershell
$agent = 'my' # Hằng: 'hang'
$dbName = Read-Host 'Exact existing test database name from step 1'
if ($dbName -notmatch "^ecobike_test_codex_${agent}_[a-z0-9_]+$") { throw 'Wrong test database name' }
$securePassword = Read-Host 'Existing local PostgreSQL postgres password' -AsSecureString
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '5432'
$env:DB_USER = 'postgres'
$env:DB_NAME = $dbName
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('postgres', $securePassword).Password
$env:ECOBIKE_E2E_BASE_URL = if ($agent -eq 'my') { 'http://127.0.0.1:5181' } else { 'http://127.0.0.1:5182' }
$health = Invoke-RestMethod "$env:ECOBIKE_E2E_BASE_URL/api/health/database"
if ($health.database.database -ne $dbName) { throw 'Browser proxy points to the wrong database' }
npm.cmd run test:e2e --workspace frontend -- --workers=1
if ($LASTEXITCODE -ne 0) { throw 'Browser regression failed' }
```

The E2E process must use the same test database as the backend. Check the proxied `/api/health/database` response before fixtures; browser tests also check it. Inspect screenshots at the required widths and report only tests actually run. When finished with a shell, remove its temporary secrets with `Remove-Item Env:PGPASSWORD, Env:DB_PASSWORD -ErrorAction SilentlyContinue`.

## PR evidence

Record the branch/commit, test database name, `current_database()` result, 57-table check, exact backend/E2E commands and pass counts, health response database name, and screenshots actually inspected. Do not include the database password or connection string. If PostgreSQL is inaccessible, mark the batch `BLOCKED/untested`, then continue an independent task without claiming a full-stack PASS.
