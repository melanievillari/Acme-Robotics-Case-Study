import { createAppContext } from "./appContext.js";
import { createApp } from "./http/app.js";

const port = Number(process.env.PORT ?? 4000);
const ctx = createAppContext();
const app = createApp(ctx);

app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`Route-override authority API listening on http://localhost:${port}`);
});
