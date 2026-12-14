import { createApp } from "../../artifacts/api-server/src/v1/app";
import { createStore } from "../../artifacts/api-server/src/v1/store";

export async function startProjectLifecycleTestApi(
  dataDir: string,
  webOrigin: string,
  port: number,
) {
  const store = await createStore({ dataDir });
  const server = createApp({ store, webOrigin });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  return {
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      await store.close();
    },
  };
}
