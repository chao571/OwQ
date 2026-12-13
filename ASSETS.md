# 素材来源

首页、导航和公开分享图共用 `public/mark.svg`。颜文字的 O 和 Q 是圆眼睛，眼白为实心白色，无瞳孔，w 是嘴巴，四款表情复用同一组 SVG 片段。仅首页颜文字使用 `src/face.jsx` 内的 SVG 滤镜表现凸起的字形，眼圈用浅色斜面和下沿高光表现凹陷，眼白为不透明白色，左上缘有淡淡的内阴影，CSS 控制眼圈开合、按压和回弹。导航及分享图沿用静态字标。站点图标使用 `public/symbol.svg`。字标、图标和山峦、鲸鱼、行星示例插图均为项目自绘 SVG。仓库截图和动图来自本地 Chromium，不打包进站点。

中文标题使用 [Noto Sans CJK SC Medium](https://github.com/notofonts/noto-cjk/tree/Sans2.004/Sans) 的本地 WOFF 子集，仅包含首页和列表标题所需的汉字和标点。© 2014–2021 Adobe，遵循 [SIL Open Font License 1.1](public/heading-LICENSE.txt)。

Inter 字体由 @fontsource-variable/inter 提供，遵循 SIL Open Font License。界面图标来自 lucide-react，遵循 ISC 等上游许可。GitHub 标识仅用于标示服务集成。

旅行海报的[湖边照片](https://images.unsplash.com/photo-1470770841072-f978cf4d019e)来自 [Unsplash](https://unsplash.com/license)。原图保存在 `server/lake.jpg`，演示海报由 `server/seed.js` 在本地合成。

演示头像来自 [Unsplash](https://unsplash.com/license)，本地保存为小尺寸 JPEG。示例姓名与活动均为虚构，照片人物与站点无关。下列编号对应 public/faces 下的文件名。

- [1.jpg](https://images.unsplash.com/photo-1500648767791-00dcc994a43e)
- [2.jpg](https://images.unsplash.com/photo-1494790108377-be9c29b29330)
- [3.jpg](https://images.unsplash.com/photo-1506794778202-cad84cf45f1d)
- [4.jpg](https://images.unsplash.com/photo-1534528741775-53994a69daeb)
- [5.jpg](https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d)
- [6.jpg](https://images.unsplash.com/photo-1531123897727-8f129e1688ce)
- [7.jpg](https://images.unsplash.com/photo-1506794778202-cad84cf45f1d)
- [8.jpg](https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91)
- [9.jpg](https://images.unsplash.com/photo-1535713875002-d1d0cf377fde)
- [10.jpg](https://images.unsplash.com/photo-1517841905240-472988babdf9)
- [11.jpg](https://images.unsplash.com/photo-1519085360753-af0119f7cbe7)
- [12.jpg](https://images.unsplash.com/photo-1524504388940-b1c1722653e1)
- [13.jpg](https://images.unsplash.com/photo-1472099645785-5658abf4ff4e)
- [14.jpg](https://images.unsplash.com/photo-1502823403499-6ccfcf4fb453)
- [15.jpg](https://images.unsplash.com/photo-1527980965255-d3b416303d12)

Docker 构建使用 [Noto Sans CJK SC](https://github.com/notofonts/noto-cjk/tree/Sans2.004)，遵循 [SIL Open Font License 1.1](server/OFL.txt)，仅用于服务端分享图。
