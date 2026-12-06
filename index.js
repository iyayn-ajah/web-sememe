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

  if (!width || !height) {
    throw new Error('Ukuran gambar tidak dapat dibaca');
  }

  const fontSize = Math.max(12, Math.floor(height / 7.5));
  const outlineWidth = Math.max(1, Math.floor(fontSize / 20));
  const margin = 10;

  const makeText = (text, y) => {
    const content = escapeXml(String(text).toUpperCase());
    if (!content) return '';

    return `
      <text
        x="${width / 2}"
        y="${y}"
        text-anchor="middle"
        dominant-baseline="hanging"
        font-family="Impact, 'Arial Narrow', sans-serif"
        font-size="${fontSize}px"
        font-weight="900"
        textLength="${width - margin * 2}"
        lengthAdjust="spacingAndGlyphs"
        fill="white"
        stroke="black"
        stroke-width="${outlineWidth * 2}"
        stroke-linejoin="round"
        paint-order="stroke fill"
      >${content}</text>`;
  };

  const svg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      ${makeText(topString, 8)}
      ${makeText(bottomString, height - fontSize - height * 0.07)}
    </svg>
  `);

  const result = image.composite([{ input: svg }]);

  if (metadata.format === 'gif') {
    return result.gif({ loop: 0 }).toBuffer();
  }

  return result.jpeg().toBuffer();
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
    const output = await memegen(uploadedFile.data, text1, text2);
    const metadata = await sharp(uploadedFile.data, { animated: true }).metadata();
    const mimeType = metadata.format === 'gif' ? 'image/gif' : 'image/jpeg';
    const extension = metadata.format === 'gif' ? 'gif' : 'jpg';
    const imageData = `data:${mimeType};base64,${output.toString('base64')}`;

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
    res.status(400).send('Gambar tidak dapat diproses. Pastikan file yang diunggah adalah gambar yang valid.');
  }
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Server berjalan di http://localhost:${port}`);
  });
}

module.exports = app;
module.exports.memegen = memegen;
