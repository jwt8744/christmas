# 冬日邮局 · Merry Christmas

给你的一棵圣诞树。点开树正面的相框，就能读到涛涛写给宝宝的明信片。通过完整的礼物链接还可以翻看六张照片。

[打开公开圣诞礼物](https://captainland.icu/christmas/) · [备用地址](https://jwt8744.github.io/christmas/)

## 本地预览

使用 Node.js 22.12 或更新版本，在仓库目录运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。运行 `npm run build` 生成静态网站，`npm run preview` 可预览构建结果。发布时将 `dist` 目录放到 HTTPS 静态托管即可。字体、配图、手势模型和 WebAssembly 运行时均由本站提供。

## 玩法

- 进入贺卡会尝试播放 Anson Seabra 的[《Christmas List》](https://music.163.com/song?id=1999170057)。音乐由网易云音乐提供。如浏览器限制自动播放，点右上角的音符即可播放、暂停或继续。失败时点音符重试。
- 拖动树身旋转，鼠标滚轮或双指缩放。「散作星光」和「聚成圣诞树」切换两种形态。
- 点击树上的照片，或按「拆开照片」取下当前朝向正面的相框。点大照片收回，左右按钮或方向键翻页，Esc 关闭。
- 「开启手势」会请求使用前置摄像头。授权后才会下载约 8.7 MB 的压缩模型和运行时，显示进度，网络中断时会自动重试失败的分片。张手散开、握拳成树、移动手掌转动树，拇指与食指捏合可以取下或收回照片。关掉手势会释放摄像头。摄像头识别需要 HTTPS 或 localhost。
- 支持 WebGL 2 的设备使用 Three.js 场景。其他设备使用仍可旋转、缩放和查看照片的二维版本。

## 分享和保存

这是一份只读礼物。普通网址只展示明信片，分享照片时需要保留完整链接中的 `#g=` 部分。照片以加密文件存放在 `public/albums/`，浏览器使用链接中的密钥在本地解密。请勿把完整链接提交到公开仓库。

收到完整链接的人可以查看并保存照片。「保存相册长图」会在设备上生成一张 JPG，可直接下载或在预览中长按保存。

## 实现

React、TypeScript、Three.js、React Three Fiber、Drei、React Three Postprocessing 和 MediaPipe Hand Landmarker。手势模型来源和许可证见 `public/hand/`。
