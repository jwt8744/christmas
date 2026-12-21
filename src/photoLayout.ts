// Stagger the two back frames so neither selfie appears edge-on at opening.
const giftAngles = [-0.58, 2.78, -0.91, 0, 0.91, -2.78, 0.58]

// The postcard opens the album but hangs at the center of the spiral.
export function photoSlot(index: number, count: number) {
  const center = Math.floor(count / 2)
  const slot = index === 0 ? center : index <= center ? index - 1 : index
  return {
    fraction: count === 1 ? 0.51 : 0.81 - 0.71 * slot / (count - 1),
    angle: count === giftAngles.length ? giftAngles[slot] : (slot - center) * 2.4,
  }
}

export function photoFrame(ratio: number) {
  const imageWidth = Math.round(288 * Math.min(1, ratio))
  const imageHeight = Math.round(288 / Math.max(1, ratio))
  return { imageWidth, imageHeight, width: imageWidth + 32, height: imageHeight + 88 }
}
