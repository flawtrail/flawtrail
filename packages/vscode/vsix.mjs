// A .vsix is a zip: the extension in extension/, a manifest that says what it is, and the
// types of its files. Everything in the manifest comes from package.json.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { zipSync } from "fflate";

/** The package.json that VS Code gets. A name with a scope isn't one for an extension. */
export const forInstalling = ({ scripts: _, devDependencies: _d, private: _p, type: _t, ...pkg }) => ({ ...pkg, name: "flawtrail-themes", main: "./extension.js" });

/** VS Code shows the README without the repository around it, so links and pictures say where that is. */
export function onGitHub(readme, { url, directory }) {
  const base = `${url.replace(/\.git$/, "")}/`;
  return readme.replace(/(!?)(\[[^\]]*\]\()(?![a-z]+:|#)([^)\s]+)/g, (_all, picture, text, to) => `${picture}${text}${new URL(`${picture ? "raw" : "blob"}/HEAD/${directory}/${to}`, base).href}`);
}

const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function vsixManifest(pkg) {
  const github = pkg.repository.url;
  const properties = {
    "Code.Engine": pkg.engines.vscode,
    "Code.ExtensionKind": pkg.extensionKind.join(","),
    "Code.ExecutesCode": true,
    "Services.Links.Source": github,
    "Services.Links.Getstarted": github,
    "Services.Links.GitHub": github,
    "Services.Links.Support": pkg.bugs,
    "Services.Links.Learn": pkg.homepage,
    "Services.Branding.Color": pkg.galleryBanner.color,
    "Services.Branding.Theme": pkg.galleryBanner.theme,
    "Services.GitHubFlavoredMarkdown": true,
    "Services.Content.Pricing": "Free",
  };
  const assets = { "Code.Manifest": "package.json", "Services.Content.Details": "readme.md", "Services.Content.License": "LICENSE.txt", "Services.Icons.Default": pkg.icon };
  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(pkg.name)}" Version="${xml(pkg.version)}" Publisher="${xml(pkg.publisher)}" />
    <DisplayName>${xml(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(pkg.description)}</Description>
    <Tags>${xml(pkg.keywords.join(","))}</Tags>
    <Categories>${xml(pkg.categories.join(","))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
${Object.entries(properties).map(([id, value]) => `      <Property Id="Microsoft.VisualStudio.${id}" Value="${xml(value)}" />`).join("\n")}
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/${xml(pkg.icon)}</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
${Object.entries(assets).map(([type, file]) => `    <Asset Type="Microsoft.VisualStudio.${type}" Path="extension/${xml(file)}" Addressable="true" />`).join("\n")}
  </Assets>
</PackageManifest>
`;
}

const TYPES = { css: "text/css", html: "text/html", js: "application/javascript", json: "application/json", md: "text/markdown", mjs: "application/javascript", png: "image/png", svg: "image/svg+xml", txt: "text/plain", vsixmanifest: "text/xml", woff2: "font/woff2" };

function contentTypes(files) {
  const endings = [...new Set(files.map((f) => extname(f).slice(1)).filter(Boolean))].sort();
  return `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${endings.map((e) => `<Default Extension=".${xml(e)}" ContentType="${TYPES[e] ?? "application/octet-stream"}" />`).join("")}</Types>
`;
}

/** Packs the folder of a finished extension, and gives the names of what is in the file. The same folder always makes the same file. */
export function writeVsix(folder, to) {
  const inside = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort();
  const files = { "extension.vsixmanifest": Buffer.from(vsixManifest(JSON.parse(readFileSync(join(folder, "package.json"), "utf8")))) };
  for (const path of inside) files[`extension/${path.slice(folder.length + 1).replaceAll("\\", "/")}`] = readFileSync(path);
  files["[Content_Types].xml"] = Buffer.from(contentTypes(Object.keys(files)));
  writeFileSync(to, zipSync(files, { level: 9, mtime: "2026-01-01T00:00:00" }));
  return Object.keys(files);
}
