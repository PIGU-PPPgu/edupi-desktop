-- Expand edupi-materials Storage bucket allowed MIME types for Teaching Audio (.mp3/.wav/.m4a),
-- Markdown/CSV/ICS teaching uploads, HEIC photos, and generic attachments.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/aac',
  'audio/ogg',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/calendar',
  'application/json',
  'application/octet-stream'
]
WHERE id = 'edupi-materials';
