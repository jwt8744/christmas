# 冬日邮局 · Merry Christmas

给你的一棵圣诞树。树上挂着五张冬日照片和一张涛涛写给宝宝的明信片。点开树正面的相框就能读信。

[打开公开圣诞礼物](https://jwt8744.github.io/christmas/)

## 本地预览

使用 Node.js 22.12 或更新版本，在仓库目录运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。运行 `npm run build` 生成静态网站，`npm run preview` 可预览构建结果。发布时将 `dist` 目录放到 HTTPS 静态托管即可。字体、配图、手势模型和 WebAssembly 运行时均由本站提供。

## 玩法

- 进入贺卡会尝试播放 Anson Seabra 的《Christmas List》。若没有声音，点右上角的音符。部分浏览器还需要点一次弹出的播放键。开始播放后，点音符可暂停或继续。连接失败时，点音符重试。
- 拖动树身旋转，鼠标滚轮或双指缩放。「散作星光」和「聚成圣诞树」切换两种形态。
- 点击树上的照片，或按「拆开照片」取下当前朝向正面的相框。点大照片收回，左右按钮或方向键翻页，Esc 关闭。
- 「开启手势」会请求使用前置摄像头。张手散开、握拳成树、移动手掌转动树，拇指与食指捏合可以取下或收回照片。关掉手势会释放摄像头。摄像头识别需要 HTTPS 或 localhost。
- 支持 WebGL 2 的设备使用 Three.js 场景。其他设备使用仍可旋转、缩放和查看照片的二维版本。

## 换成自己的礼物

1. 在网页点「拆开照片」，选「换照片 · 写一句话」。选图、写留言并保存。浏览器会把图片居中裁成方形，修改保存在当前设备的浏览器里。
2. 点「保存相册长图」把当前照片与留言存成一张 JPG，可直接在相册查看或发给朋友。也可以在生成的预览里长按保存。[查看默认相册长图](https://jwt8744.github.io/christmas/first-christmas-album.jpg)
3. 编辑区里的相册备份可用于恢复以前的 `christmas-album.json`，或导出一份新的备份。要更新公开贺卡，把配置备份放到项目的 `public/christmas-album.json` 后重新构建并部署。

也可以直接替换 `public/photos/` 下的配图，编辑 `public/christmas-album.json` 的 `caption` 和 `alt`。如果发布在公开仓库或公开网页，访问者可以查看对应的素材。

## 实现

React、TypeScript、Three.js、React Three Fiber、Drei、React Three Postprocessing 和 MediaPipe Hand Landmarker。手势模型来源和许可证见 `public/hand/`。首版冬日配图为本项目原创。
