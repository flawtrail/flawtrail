// The pages are drawn by another part of the server, which asks here for the language.
export default defineEventHandler((event) => {
  let language: Promise<string> | undefined;
  event.context.language = () => (language ??= languageOf(event));
});

declare module "h3" {
  interface H3EventContext {
    language?: () => Promise<string>;
  }
}
