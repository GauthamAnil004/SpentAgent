# SpendAgent unit tests

Place this folder at `SpentAgent\unit-tests` (next to `frontend\` and `api\`).

## Frontend (45 tests, mocha + jsdom)
    cd unit-tests
    npm install
    npm run test:console

## Backend (33 tests, pytest)
    cd unit-tests\python
    pip install -r requirements-test.txt
    python -m pytest -v

The database module is stubbed, so no database, network or secrets are needed.
Failing tests are real defects in the app; see the Defects sheet of SpendAgent_Web_Test_Report.xlsx.
