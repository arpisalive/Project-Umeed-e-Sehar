UMEED-E-SEHAR WEBSITE
  index.html          Home page (mission, live counter, donate, team)
  evidence.html       Documented field reports (?c=<slug> for a single report)
  live.html           Full-screen stage demo counter (also reachable via /?stage=1)
  404.html            Custom not-found page
  style.css           Unified editorial stylesheet
  script.js           Shared page behaviour
  live.js             Normal-page 30s live counter
  stage.js            Stage-mode 3s live counter with backoff & auto-slowdown
  evidence.js         Evidence archive & accessible lightbox
  data/project.js     Goal, payment details, team, contact (edit freely)
  data/evidence.js    Field reports & redacted receipt links
  netlify/functions/  Automatic donation backend (ingest, totals, reconcile)
  apps-script/        Google Apps Script Gmail monitor (paste into script.google.com)
  tests/              Offline test suite (run: node tests/run-tests.mjs)
  MAINTAINING.md      Plain-English maintenance guide
  STAGE-RUNBOOK.md    One-page live stage presentation runbook
