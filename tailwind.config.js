/* Tailwind 配置（从 index.html 里的内联配置搬到这里）
 *
 * 网站运行时不需要这个文件，它只在“重新生成 css/tailwind.css”时使用。
 * 以后在 index.html 或 js/app.js 里用了新的 Tailwind 类名，需要联网重新生成一次：
 *
 *   npx tailwindcss@3.4.17 -c tailwind.config.js -i css/tailwind.src.css -o css/tailwind.css --minify
 *
 * （在“电子手账”文件夹里运行）
 */
module.exports = {
  // 扫描这些文件里出现的类名，只把用到的样式打包进 css/tailwind.css
  content: ['./index.html', './js/**/*.js'],
  theme: {
    extend: {
      colors: {
        paper:  { DEFAULT: '#fbf8f3' },   // 手账纸面
        canvas: { DEFAULT: '#eef2ec' },   // 画布外围的桌面
        mint:   { 50: '#f1f7f2', 100: '#dcebdf', 300: '#a9cdb1', 500: '#6fa57b', 700: '#45734f' },
        peach:  { 100: '#fde6dc', 300: '#f6b9a2', 500: '#e7866a' },
        ink:    { DEFAULT: '#2f2b27', soft: '#6f685f' },
      },
      fontFamily: {
        ui:    ['"DM Sans"', '"PingFang SC"', '"Microsoft YaHei"', 'system-ui', 'sans-serif'],
        hand:  ['Caveat', '"Comic Sans MS"', 'cursive'],
        round: ['"Patrick Hand"', '"Comic Sans MS"', 'cursive'],
        type:  ['"Special Elite"', '"Courier New"', 'monospace'],
      },
      boxShadow: {
        page: '0 24px 48px -24px rgba(60, 50, 35, .35), 0 2px 6px rgba(60, 50, 35, .08)',
      },
    },
  },
};
