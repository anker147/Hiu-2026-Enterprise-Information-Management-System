import { prettySize } from './format';

/**
 * 文件校验（PRD §4.11 / §8.5）：类型白名单 15 类、单文件 ≤ 20MB、原始文件名合法性。
 * 这里是提交前的即时反馈；服务端另有 MIME 声明与魔数嗅探兜底，不信任前端结论。
 */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const CAPACITY_BYTES = 1024 ** 3; // 资料库总量水位 1GB
export const AVATAR_SIZE = 512;
export const AVATAR_MAX_BYTES = 512 * 1024;

export const FILE_WHITELIST = [
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv',
  'png', 'jpg', 'jpeg', 'webp', 'gif', 'zip', '7z', 'mp4',
];
export const FILE_ACCEPT = FILE_WHITELIST.map((e) => `.${e}`).join(',');
export const AVATAR_ACCEPT = 'image/jpeg,image/png,image/webp';

export const extOf = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');

/** Windows 非法字符与控制字符、. / ..、结尾点或空格（借鉴 Stella validName） */
export function validateFileName(name) {
  const n = (name || '').trim();
  if (!n) return '文件名不能为空';
  if (n.length > 255) return '文件名不能超过 255 字符';
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(n)) return '文件名不能包含 < > : " / \\ | ? * 等字符';
  if (n === '.' || n === '..' || /[. ]$/.test(n)) return '文件名不能以点或空格结尾';
  return '';
}

/** 返回错误文案；空串表示通过 */
export function validateFile(file) {
  const nameError = validateFileName(file.name);
  if (nameError) return nameError;
  const ext = extOf(file.name);
  if (!FILE_WHITELIST.includes(ext)) return `不支持的类型「.${ext}」，仅限白名单内的 15 类文件`;
  if (!file.size) return '文件为空，无法上传';
  if (file.size > MAX_FILE_BYTES) return `超过单文件 20MB 上限（当前 ${prettySize(file.size)}）`;
  return '';
}

/** 按扩展名给出展示用类型 */
export function fileKind(name) {
  const ext = extOf(name);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  if (['zip', '7z'].includes(ext)) return 'archive';
  if (ext === 'mp4') return 'video';
  if (['doc', 'docx', 'txt', 'md', 'pdf'].includes(ext)) return 'doc';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return 'sheet';
  if (['ppt', 'pptx'].includes(ext)) return 'slides';
  return 'file';
}

/**
 * 图片 → 正方形居中裁剪并压缩为 JPEG data URL（头像：PRD §4.11 前端 canvas 压缩 512×512）。
 * 真实接口只传压缩结果；mock 阶段直接把结果存进档案。
 */
export function compressImage(file, size = AVATAR_SIZE, quality = 0.86) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      reject(new Error('仅支持 JPG / PNG / WebP 图片'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        canvas.getContext('2d').drawImage(
          img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size,
        );
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败，请换一张试试'));
    };
    img.src = url;
  });
}
