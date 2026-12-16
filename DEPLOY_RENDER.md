# Deploy AgentVault on Render

This guide gets the dashboard and API online first. You do not need Fiber nodes to deploy the web app. Without Fiber RPC endpoints configured, the app will report the Fiber connection as unavailable; do not mistake that for a completed payment integration.

## Create the Blueprint

1. Sign in to [Render](https://dashboard.render.com/).
2. Open [Blueprints](https://dashboard.render.com/blueprints).
3. Select **New Blueprint Instance**.
4. Connect the GitHub account that can access `mahmudsudo/agentvault-fiber`.
5. Select repository `mahmudsudo/agentvault-fiber`, branch `main`.
6. Confirm Render found the root-level `render.yaml`.
7. Review the resources and apply the Blueprint.

The Blueprint currently requests:
- `agentvault`: Node web service, Free plan, Frankfurt region.
- `agentvault-db`: PostgreSQL, Free plan, Frankfurt region.

No Fiber RPC URL is requested during this initial deployment. This is intentional: it lets you get the web app online before connecting separately hosted Fiber nodes.

## Wait for the first deploy

1. Open the `agentvault` web service.
2. Watch **Events** and **Logs** while Render installs packages, builds the frontend and starts the Express server.
3. The service uses `/api/health` as its HTTP health check. It returns success only when the PostgreSQL connection responds.
4. When the deploy is marked **Live**, open the service's `onrender.com` URL.

If deployment fails, open the failed deploy's build/runtime logs and copy the first actual error (not just the final "deploy failed" line).

## Sign in to the dashboard

Render generates `API_ACCESS_TOKEN` during Blueprint creation.

1. In the `agentvault` service, open **Environment**.
2. Find `API_ACCESS_TOKEN` and reveal/copy its value.
3. Open the deployed AgentVault URL and paste the token into the owner-token field.
4. Confirm the dashboard can load the owner-only controls and PostgreSQL-backed state.

Treat this value as a password. Do not paste it into chat, screenshots, a public issue or GitHub.

## Connect Fiber later

When two Fiber nodes are ready and the API service can securely reach their JSON-RPC endpoints:

1. Open the service's **Environment** page.
2. Add `FIBER_RECEIVER_RPC_URL` pointing to the receiver node.
3. Add `FIBER_PAYER_RPC_URL` pointing to the payer node.
4. Save changes and trigger a redeploy if Render does not automatically restart the service.
5. Check the dashboard's Fiber status.
6. Run the two-node invoice/payment smoke test from a machine that can reach the app API and both Fiber nodes.

Do not set these values to `http://127.0.0.1:...` unless Fiber nodes run inside the same container (they do not in this Blueprint). Do not expose an unauthenticated Fiber RPC endpoint directly to the public internet. Use a private network or an authenticated, encrypted tunnel.

## Free-tier warning

This Blueprint uses free resources for a temporary hackathon deployment:
- Free web services spin down after 15 minutes of inactivity; waking can take around one minute.
- Free PostgreSQL has a 1 GB limit and expires 30 days after creation. Export/upgrade before expiry if you need the stored data.
- Free services are intended for prototypes and testing, not production uptime.

Check Render's current [free instance limitations](https://render.com/docs/free) before applying the Blueprint. The Blueprint does not provision Fiber nodes, testnet funds, peers or payment channels.
