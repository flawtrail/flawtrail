import { type Flawtrail, xmlChildren, xmlText, type XmlNode } from "@flawtrail/plugin-kit";

// Small helpers for reports in XML.

export function readXml(flawtrail: Flawtrail, text: string) {
  try {
    return flawtrail.xml(text);
  } catch (e) {
    const { message } = e as Error;
    throw new Error(/valid XML/.test(message) ? `${message} If the scan was stopped halfway, the end of the file is missing.` : message);
  }
}

export const child = (node: XmlNode | undefined, name: string): XmlNode | undefined => xmlChildren(node, name)[0];
export const textOf = (node: XmlNode | undefined, name: string): string => xmlText(child(node, name)).trim();
/** Everything at this path: all(report, "HOST_LIST", "HOST"). */
export const all = (node: XmlNode | undefined, ...path: string[]): XmlNode[] => path.reduce<XmlNode[]>((nodes, name) => nodes.flatMap((n) => xmlChildren(n, name)), node ? [node] : []);
