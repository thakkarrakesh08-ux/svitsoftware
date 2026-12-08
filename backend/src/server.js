import { createApp } from './app.js';
import { validateEnvironment } from './config/env.js';

const config = validateEnvironment();
createApp(config).listen(config.port, () => {
  console.log(`EduTrack API listening on port ${config.port}`);
});
