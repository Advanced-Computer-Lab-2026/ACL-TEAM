# University Schedule Management System

## Motivation
## Build Status
## Code Style
## Screenshots
## Tech/Framework Used
MERN stack: MongoDB, Express, React (Vite), Node.js
## Features
## Code Examples
## Installation

### Backend
```bash
cd server
npm install
cp .env.example .env      # then fill in the database, JWT, and SMTP settings
npm run seed              # creates one demo user per role
npm run dev               # http://localhost:5000
```

Password reset email is configured for Gmail SMTP (`smtp.gmail.com`, port 587 with
STARTTLS). Set `EMAIL_FROM` and `SMTP_USER` to the Gmail address that will send the
messages, and set `SMTP_PASSWORD` to that account's Google App Password. Google
requires 2-Step Verification to create an App Password; do not use your normal
Google account password. For port 465, `SMTP_SECURE` defaults to `true`; for other
ports it defaults to `false`. Keep credentials in `server/.env` and never commit
that file. Google Workspace accounts may require an administrator to enable SMTP
relay or SMTP authentication.

### Frontend
```bash
cd client
npm install
npm run dev               # http://localhost:5173 (proxies /api to :5000)
```

## API References
## Tests
## Contribute
## Credits
## License
