# 素材来源

首页、导航和公开分享图共用 `public/mark.svg`。颜文字的 O 和 Q 是圆眼睛，眼白为实心白色，无瞳孔，w 是嘴巴，四款表情复用同一组 SVG 片段。仅首页颜文字使用 `src/face.jsx` 内的 SVG 滤镜表现凸起的字形，眼圈用浅色斜面和下沿高光表现凹陷，眼白为不透明白色，左上缘有淡淡的内阴影，CSS 控制眼圈开合、按压和回弹。导航及分享图沿用静态字标。站点图标使用 `public/symbol.svg`。背景气泡为可点选的网页文字。字标、图标和示例成果插图均为项目自绘 SVG。仓库截图和动图来自本地 Chromium，不打包进站点。

中文标题使用 [Noto Sans CJK SC Medium](https://github.com/notofonts/noto-cjk/tree/Sans2.004/Sans) 的本地 WOFF 子集，仅包含首页和列表标题所需的汉字和标点。© 2014–2021 Adobe，遵循 [SIL Open Font License 1.1](public/heading-LICENSE.txt)。

首页 AI 客户端图标 `public/ai-icons.webp` 由站长 chaos 制作（含 Gemini 图标），为 4 × 3 精灵图，按 `src/ai-fan.jsx` 中的顺序取格。图标形象指代对应的第三方客户端，仅用于跳转入口。

Inter 字体由 @fontsource-variable/inter 提供，遵循 SIL Open Font License。界面图标来自 lucide-react，遵循 ISC 等上游许可。GitHub 标识仅用于标示服务集成。

Docker 构建使用 [Noto Sans CJK SC](https://github.com/notofonts/noto-cjk/tree/Sans2.004)，遵循 [SIL Open Font License 1.1](server/OFL.txt)，仅用于服务端分享图。
