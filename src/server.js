const { createApp } = require('./app');
const port = Number(process.env.PORT || 3000);
const app = createApp();
app.listen(port, () => console.log(`Ardoise démarrée sur http://localhost:${port}`));
// Relances automatiques une fois par jour si aucun cron externe n'est configuré.
if (process.env.AUTO_REMINDERS_INTERNAL !== '0') {
  setInterval(() => app.locals.runAutoReminders().catch(console.error), 24 * 3600e3);
}
