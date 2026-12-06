const express = require('express');
const fileUpload = require('express-fileupload');
const sharp = require('sharp');

const app = express();
const port = process.env.PORT || 3000;

function escapeXml(text) {
  return text.replace(/[<>&'"]/g, (char) => {
    const entities = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      "'": '&apos;',
      '"': '&quot;',
    };
    return entities[char];
  });
}

async function memegen(buffer, topString = '', bottomString = '') {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('buffer harus berupa Node.js Buffer');
  }

  const image = sharp(buffer, { animated: true });
  const metadata = await image.metadata();
  const width = metadata.width;
  const height = metadata.pageHeight || metadata.height;

  if (!width || !height || !metadata.format) {
    throw new Error('Ukuran atau format gambar tidak dapat dibaca');
  }

  const margin = Math.max(4, Math.floor(Math.min(width, height) * 0.035));
  const maxTextWidth = Math.max(1, width - margin * 2);
  const baseFontSize = Math.max(12, Math.floor(height / 7.5));
  const outlineWidth = Math.max(1, Math.floor(baseFontSize / 20));

  const makeText = (text, position) => {
    const content = escapeXml(String(text).trim().toUpperCase());
    if (!content) return '';

    // Shrink long captions to fit instead of stretching every caption to the full image width.
    const characterCount = Array.from(String(text).trim()).length;
    const fontSize = Math.max(
      1,
      Math.min(baseFontSize, Math.floor(maxTextWidth / Math.max(1, characterCount * 0.68))),
    );
    const y = position === 'top' ? margin + fontSize : height - margin;

    return `<text x="${width / 2}" y="${y}" text-anchor="middle"
      font-family="Impact, Arial Narrow, Arial, sans-serif" font-size="${fontSize}"
      font-weight="900" fill="#fff" stroke="#000"
      stroke-width="${Math.max(1, Math.floor(fontSize / 10))}"
      stroke-linejoin="round" paint-order="stroke fill">${content}</text>`;
  };

  const svg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      ${makeText(topString, 'top')}
      ${makeText(bottomString, 'bottom')}
    </svg>
  `);

  // Sharp applies the same overlay to every frame when the input is opened with animated: true.
  const result = image.composite([{ input: svg }]);
  const animated = (metadata.pages || 1) > 1;

  if (metadata.format === 'gif') {
    return { data: await result.gif({ loop: metadata.loop || 0 }).toBuffer(), format: 'gif' };
  }

  if (metadata.format === 'webp' && animated) {
    return { data: await result.webp({ loop: metadata.loop || 0 }).toBuffer(), format: 'webp' };
  }

  // Sharp decodes common image formats (JPEG, PNG, WebP, GIF, TIFF, AVIF, etc.).
  // Keep animated GIF/WebP animation; convert other inputs into a widely supported JPEG.
  return { data: await result.jpeg({ quality: 90 }).toBuffer(), format: 'jpeg' };
}

app.use(fileUpload({
  limits: { fileSize: 10 * 1024 * 1024 },
  abortOnLimit: true,
  responseOnLimit: 'Ukuran file maksimal 10 MB.',
}));
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res) => {
  res.sendFile(__dirname + '/index.html');
});

app.post('/upload', async (req, res) => {
  const uploadedFile = req.files && req.files.file;
  if (!uploadedFile || Array.isArray(uploadedFile)) {
    return res.status(400).send('Silakan pilih satu gambar untuk membuat meme.');
  }

  const text1 = req.body.text1 || '';
  const text2 = req.body.text2 || '';
  if (!text1.trim() && !text2.trim()) {
    return res.status(400).send('Isi setidaknya salah satu teks atas atau bawah.');
  }

  try {
    const { data, format } = await memegen(uploadedFile.data, text1, text2);
    const mimeType = format === 'gif' ? 'image/gif' : format === 'webp' ? 'image/webp' : 'image/jpeg';
    const extension = format === 'jpeg' ? 'jpg' : format;
    const imageData = `data:${mimeType};base64,${data.toString('base64')}`;

    res.type('html').send(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Hasil Meme</title>
  <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet">
</head>
<body class="bg-gray-100 flex items-center justify-center min-h-screen p-6">
  <main class="bg-white shadow-lg rounded-lg p-8 max-w-2xl w-full text-center">
    <h1 class="text-2xl font-bold text-gray-800 mb-6">Hasil Meme</h1>
    <img src="${imageData}" alt="Hasil meme" class="mx-auto max-w-full h-auto rounded-lg shadow-md border-2 border-gray-200">
    <p class="text-gray-700 my-6">Ini dia kak hasilnya!</p>
    <a href="${imageData}" download="meme.${extension}" class="inline-block bg-blue-500 text-white py-2 px-4 rounded hover:bg-blue-600">Unduh meme</a>
    <a href="/" class="inline-block ml-2 text-blue-600 hover:underline">Buat meme lagi</a>
  </main>
</body>
</html>`);
  } catch (error) {
    console.error('Error saat membuat meme:', error.message);
    res.status(400).send('Gambar tidak dapat diproses. Pastikan file yang diunggah adalah gambar yang valid dan formatnya didukung.');
  }
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Server berjalan di http://localhost:${port}`);
  });
}

module.exports = app;
module.exports.memegen = memegen;
