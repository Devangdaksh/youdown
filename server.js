const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const youtubedl = require('yt-dlp-exec');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));
app.use('/downloads', express.static(path.join(__dirname, 'downloads')));

function isYouTubeUrl(value) {
  try {
    const url = new URL(value);
    return url.hostname.includes('youtube.com') || url.hostname.includes('youtu.be');
  } catch {
    return false;
  }
}

function parseYouTubeId(value) {
  try {
    const url = new URL(value);
    if (url.hostname.includes('youtu.be')) {
      return url.pathname.slice(1);
    }
    if (url.hostname.includes('youtube.com')) {
      return url.searchParams.get('v') || null;
    }
    return null;
  } catch {
    return null;
  }
}

function createSampleFormats() {
  return [
    { label: '720p MP4', code: '720p_mp4', size: 'approx 28 MB' },
    { label: '480p MP4', code: '480p_mp4', size: 'approx 18 MB' },
    { label: 'MP3 Audio', code: 'mp3', size: 'High quality audio' }
  ];
}

function getFormatOptions(format) {
  if (format === 'mp3') {
    return {
      extractAudio: true,
      audioFormat: 'mp3',
      output: path.join(__dirname, 'downloads', 'audio-%(id)s.%(ext)s'),
      newline: true
    };
  }

  if (format === '720p_mp4') {
    return {
      format: 'bestvideo[height<=720]+bestaudio/best[ext=mp4]',
      output: path.join(__dirname, 'downloads', 'video-%(id)s.mp4'),
      newline: true
    };
  }

  if (format === '480p_mp4') {
    return {
      format: 'bestvideo[height<=480]+bestaudio/best[ext=mp4]',
      output: path.join(__dirname, 'downloads', 'video-%(id)s.mp4'),
      newline: true
    };
  }

  return null;
}

app.get('/api/preview', (req, res) => {
  const videoUrl = req.query.url;
  if (!videoUrl || !isYouTubeUrl(videoUrl)) {
    return res.status(400).json({ error: 'Please provide a valid YouTube video URL.' });
  }

  const videoId = parseYouTubeId(videoUrl);
  if (!videoId) {
    return res.status(400).json({ error: 'Unable to extract video ID from the URL.' });
  }

  res.json({
    videoId,
    title: `Preview data for ${videoId}`,
    thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    formats: createSampleFormats()
  });
});

app.get('/api/download', (req, res) => {
  const { videoId, format } = req.query;
  if (!videoId || !format) {
    return res.status(400).json({ error: 'Missing videoId or format in the request.' });
  }

  const formatOptions = getFormatOptions(format);
  if (!formatOptions) {
    return res.status(400).json({ error: 'Unsupported download format.' });
  }

  const downloadsPath = path.join(__dirname, 'downloads');
  if (!fs.existsSync(downloadsPath)) {
    fs.mkdirSync(downloadsPath, { recursive: true });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const process = youtubedl.exec(url, formatOptions);

  const sendEvent = (data) => {
    if (!res.writableEnded) {
      res.write(`data: ${data}\n\n`);
    }
  };

  const parseProgress = (chunk) => {
    const text = chunk.toString();
    const match = text.match(/(\d{1,3}\.\d+)%/);
    if (match) {
      sendEvent(match[1]);
    }
  };

  process.stdout?.on('data', parseProgress);
  process.stderr?.on('data', parseProgress);

  const fileName = format === 'mp3'
    ? `audio-${videoId}.mp3`
    : `video-${videoId}.mp4`;
  const fileUrl = `${req.protocol}://${req.get('host')}/downloads/${fileName}`;

  process.on('close', () => {
    sendEvent(`done:${fileUrl}`);
    res.end();
  });

  process.on('error', (error) => {
    sendEvent(`error:${error.message}`);
    res.end();
  });

  req.on('close', () => {
    process.kill();
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
