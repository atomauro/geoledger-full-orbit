import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Static assets only; no incremental cache backend is required.
export default defineCloudflareConfig({});
