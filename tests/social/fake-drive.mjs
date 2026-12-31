import { createHash } from "node:crypto";
import { json } from "./helpers.mjs";

/** Google Drive in memory: folders and files by id, behind the same HTTP calls the helper makes. */
export function fakeDrive(files = {}) {
  const nodes = new Map();
  let next = 1;
  const add = (node) => { const id = `n${next++}`; nodes.set(id, { id, ...node }); return id; };
  const folder = (name, parent) => [...nodes.values()].find((node) => node.name === name && node.parent === parent)?.id ?? add({ name, parent, folder: true });
  const put = (path, text) => { const parts = path.split("/"); const name = parts.pop(); return add({ name, parent: parts.reduce((parent, part) => folder(part, parent), "root"), text }); };
  for (const [path, content] of Object.entries(files)) put(path, typeof content === "string" ? content : JSON.stringify(content));
  const writes = [];
  let pending = null;
  const view = (node) => ({ id: node.id, name: node.name, mimeType: node.folder ? "application/vnd.google-apps.folder" : "application/json", md5Checksum: node.text === undefined ? undefined : createHash("md5").update(node.text).digest("hex") });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") return json({ access_token: "T" });
    if (url.pathname.startsWith("/upload/")) {
      const id = url.pathname.split("/files/")[1];
      const body = JSON.parse(init.body);
      pending = id ? { id } : { name: body.name, parent: body.parents[0] };
      return new Response(null, { status: 200, headers: { location: "https://upload.example/session" } });
    }
    if (url.hostname === "upload.example") {
      const text = Buffer.from(init.body).toString("utf8");
      const id = pending.id ?? add({ name: pending.name, parent: pending.parent });
      nodes.get(id).text = text;
      writes.push(nodes.get(id).name);
      return json(view(nodes.get(id)));
    }
    if (init.method === "POST") {
      const body = JSON.parse(init.body);
      return json(view(nodes.get(add({ name: body.name, parent: body.parents[0], folder: true }))));
    }
    if (url.searchParams.get("alt") === "media") return new Response(nodes.get(url.pathname.split("/").pop()).text);
    const query = url.searchParams.get("q");
    const parent = /'([^']+)' in parents/.exec(query)[1];
    const name = /name = '([^']+)'/.exec(query)?.[1];
    return json({ files: [...nodes.values()].filter((node) => node.parent === parent && (!name || node.name === name) && (!query.includes("mimeType") || node.folder)).map(view) });
  };
  const text = (path) => path.split("/").reduce((node, name) => node && [...nodes.values()].find((entry) => entry.name === name && entry.parent === node.id), { id: "root" })?.text;
  const twin = (name, parent) => add({ name, parent: [...nodes.values()].find((node) => node.name === parent).id, folder: true });
  return { fetchImpl, writes, put, twin, text, json: (path) => JSON.parse(text(path)), size: () => nodes.size };
}

