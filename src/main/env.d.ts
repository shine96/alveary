/** 构建时写入，见 electron.vite.config.ts。发布页地址，后面接 `/latest` 或 `/download/v<版本>`。 */
declare const __RELEASES_URL__: string;

declare module '*.png?inline' {
  const dataUrl: string;
  export default dataUrl;
}
