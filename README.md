# Reporting Workspace

A workspace where a radiologist goes through a list of studies, opens one, looks at its images, writes the report, puts key images right into the text and signs it.

This page will grow with the project. Right now the repository holds the empty application shell.

## Running it on your computer

1. Install Node.js 24 from [nodejs.org](https://nodejs.org) and Yarn 1 with `npm install -g yarn`.
2. Download the project: `git clone https://github.com/illinifellow/reporting-workspace.git`, then `cd reporting-workspace`.
3. Install its libraries: `yarn install`.
4. Copy `.env.example` to a new file named `.env` and fill in the values it describes.
5. Start it: `yarn start`, then open [https://localhost:3000](https://localhost:3000) in the browser. The first start creates a local database with a few made-up demo cases; signing in needs a password hash in `.env` (see `.env.example`).
