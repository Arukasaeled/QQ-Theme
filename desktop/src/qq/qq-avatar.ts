const MAX_AVATAR_FILE_BYTES = 10 * 1024 * 1024
const MAX_AVATAR_DIMENSION = 8192
const AVATAR_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp'
])

export async function cropAvatar(file: File): Promise<string> {
  if (!AVATAR_MIME_TYPES.has(file.type)) {
    throw new Error('请选择 PNG、JPEG、WebP、GIF 或 BMP 图片。')
  }
  if (file.size > MAX_AVATAR_FILE_BYTES) {
    throw new Error('图片不能超过 10 MB。')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (Math.max(image.naturalWidth, image.naturalHeight) > MAX_AVATAR_DIMENSION) {
      throw new Error('图片宽高不能超过 8192 像素。')
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('无法处理这张图片。')
    }
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256
    )
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}
