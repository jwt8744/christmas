# Rebuild the embedded cover encoder

See [NOTICE.md](NOTICE.md) for the minih264 source and CC0 dedication. Save the C block below as `cover.c` alongside a copy of `cover-worker.js`. The reference build uses Clang 21.0.0 and Zig 0.13.0 with LLD 18.1.6.

```sh
set -eu
curl --fail --location --output minih264e.h https://raw.githubusercontent.com/lieff/minih264/5d2b0058143ae225a7eb9664bba1f7324ab4a098/minih264e.h
echo '2e1741fd7eebd067d44410d089f7616f7283766fe79304d202a6ee94a4f7d365  minih264e.h' | shasum -a 256 -c -
sed '/#include <assert.h>/d; /#include <stdio.h>/d; /#include <string.h>/d' minih264e.h > codec.h
clang --target=wasm32-unknown-unknown -mcpu=mvp -ffreestanding -fno-builtin -fno-stack-protector -fno-strict-aliasing -fwrapv -O3 -c cover.c -o cover.o
zig wasm-ld --no-entry --strip-all --export=encode --export=pixels --export=result --export-memory -z stack-size=262144 cover.o -o cover.wasm
echo '32f2460382c5f6314affb1f9c420f33a991ed37654addef1c6140d4fb0ddd6ba  cover.wasm' | shasum -a 256 -c -
python3 - <<'PY'
import base64
from pathlib import Path
p = Path('cover-worker.js')
prefix, marker, _ = p.read_text().partition("const COVER_WASM = '")
assert marker
p.write_text(prefix + marker + base64.b64encode(Path('cover.wasm').read_bytes()).decode() + "'\n})()\n")
PY
```

## Adapter source

```c
// Compile for freestanding MVP WebAssembly. No imports, allocator, SIMD or file system.
#include <stddef.h>
#include <stdint.h>
void *memset(void *dst, int value, size_t size) {
    unsigned char *p = dst;
    for (size_t i = 0; i < size; i++) p[i] = (unsigned char)value;
    return dst;
}
void *memcpy(void *dst, const void *src, size_t size) {
    unsigned char *p = dst;
    const unsigned char *q = src;
    for (size_t i = 0; i < size; i++) p[i] = q[i];
    return dst;
}
void *memmove(void *dst, const void *src, size_t size) {
    unsigned char *p = dst;
    const unsigned char *q = src;
    if (p < q) return memcpy(dst, src, size);
    while(size) { --size; p[size] = q[size]; }
    return dst;
}
#define assert(x) ((void)0)
#define MINIH264_IMPLEMENTATION
#define H264E_MAX_THREADS 1
#define H264E_SVC_API 0
#define H264E_ENABLE_DENOISE 0
#include "codec.h"

static unsigned char pool[18 * 1024 * 1024] __attribute__((aligned(16)));
static unsigned char *output;
unsigned char *pixels(void) { return pool; }
unsigned char *result(void) { return output; }

int encode(int width, int height) {
    if (width < 2 || width > 1920 || height < 2 || height > 1920 ||
        (width | height) & 1 || width * height > 1920*1080) return -1;
    H264E_create_param_t create = {0};
    H264E_run_param_t run = {0};
    H264E_io_yuv_t frame = {0};
    int psize, ssize, size;
    create.width = width; create.height = height;
    create.gop = 192; create.const_input_flag = 1;
    run.frame_type = H264E_FRAME_TYPE_KEY;
    run.qp_min = run.qp_max = 18;
    run.encode_speed = 2;
    if(H264E_sizeof(&create, &psize, &ssize)) return -2;
    int w = (width + 15) & ~15, h = (height + 15) & ~15;
    int offset = w * h * 3/2;
    if (offset + psize + ssize + 256 > (int)sizeof(pool)) return -3;
    // Reuse the RGBA input once its 4:2:0 planes have been computed.
    uint8_t *y = pool + width*height*4, *u = y + w*h, *v=u+w*h/4;
    for (int row=0;row<height;row+=2) {
        for (int col=0;col<width;col+=2) {
            int R=0,G=0,B=0;
            for (int dy=0;dy<2;dy++) {
                const uint8_t *rgba = pool + ((row+dy)*width+col)*4;
                for (int dx=0;dx<2;dx++) {
                    int r=rgba[dx*4], g=rgba[dx*4+1], b=rgba[dx*4+2];
                    R+=r; G+=g; B+=b;
                    y[(row+dy)*w+col+dx] = 16 + ((16829*r + 33039*g + 6416*b + 32768)>>16);
                }
            }
            int ci=(row/2)*(w/2)+col/2;
            u[ci] = 128 + ((-9714*R - 19071*G + 28784*B + 131072)>>18);
            v[ci] = 128 + ((28784*R - 24103*G - 4681*B + 131072)>>18);
        }
    }
    // Input rows and columns past the crop need edge extension.
    memmove(pool, y, offset);
    frame.yuv[0]=pool; frame.yuv[1]=pool+w*h; frame.yuv[2]=pool+w*h*5/4;
    for(int i=0;i<3;i++){
        int shift=i>0, sw=w>>shift, tw=width>>shift, sh=h>>shift, th=height>>shift;
        frame.stride[i]=sw;
        uint8_t *base=frame.yuv[i];
        for(int j=0;j<th;j++) memset(base+j*sw+tw,base[j*sw+tw-1],sw-tw);
        for(int j=th;j<sh;j++) memcpy(base+j*sw,base+(th-1)*sw,sw);
    }
    H264E_persist_t *enc=(void*)(pool+offset);
    H264E_scratch_t *scratch=(void*)(pool+offset+((psize+63)&~63));
    if(H264E_init(enc,&create)) return -4;
    if(H264E_encode(enc,scratch,&run,&frame,&output,&size)) return -5;
    return size;
}
```
