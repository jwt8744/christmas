# 冬日邮局 · Merry Christmas

给你的一棵圣诞树。树上的五张拍立得可以翻看，也可以换成你想送给对方的照片和留言。

[打开公开圣诞礼物](https://jwt8744.github.io/christmas/)

## 本地预览

使用 Node.js 22.12 或更新版本，在仓库目录运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。运行 `npm run build` 生成静态网站，`npm run preview` 可预览构建结果。发布时将 `dist` 目录放到 HTTPS 静态托管即可。字体、配图、手势模型和 WebAssembly 运行时均由本站提供。

## 玩法

- 点右上角「听首歌」（手机上是音符）打开 Anson Seabra 的《Christmas List》。可以在播放器里暂停，收起面板继续看树。默认使用网易云音乐，也可以切换到歌手的 SoundCloud 播放器。

- 拖动树身旋转，鼠标滚轮或双指缩放。「散作星光」和「聚成圣诞树」切换两种形态。
- 点击树上的照片，或按「拆开照片」取下当前朝向正面的相框。点大照片收回，左右按钮或方向键翻页，Esc 关闭。
- 「开启手势」会请求使用前置摄像头。张手散开、握拳成树、移动手掌转动树，拇指与食指捏合可以取下或收回照片。关掉手势会释放摄像头。摄像头识别需要 HTTPS 或 localhost。
- 支持 WebGL 2 的设备使用 Three.js 场景。其他设备使用仍可旋转、缩放和查看照片的二维版本。

## 换成自己的礼物

1. 在网页点「拆开照片」，选「换照片 · 写一句话」。选图、写留言并保存。浏览器会把图片居中裁成方形，修改保存在当前设备的浏览器里。
2. 完成编辑后点「导出整本相册」，用下载的 `christmas-album.json` 替换 `public/christmas-album.json`。导出文件含有全部照片。
3. 重新构建并部署网站。用新的浏览器或无痕窗口打开链接，即可看到收礼人会看到的版本。

也可以直接替换 `public/photos/` 下的配图，编辑 `public/christmas-album.json` 的 `caption` 和 `alt`。如果发布在公开仓库或公开网页，访问者可以查看对应的素材。

## 实现

React、TypeScript、Three.js、React Three Fiber、Drei、React Three Postprocessing 和 MediaPipe Hand Landmarker。手势模型来源和许可证见 `public/hand/`。首版冬日配图为本项目原创。
