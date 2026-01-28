# PDF Splitter (Static Website)

Split a PDF into individual pages (ZIP) or extract a selected set of pages into a new PDF — entirely in the browser.

## Features

- Drag & drop PDF upload
- **Extract pages** by range (example: `1-3,5,9`) into a single PDF
- **Split to ZIP** (each page becomes its own PDF inside a ZIP)
- Client-side processing (no uploads)

## Run locally

Open `pdf-splitter/index.html` in your browser.

If a browser blocks local file access for downloads, serve it with a tiny local server instead.

## Deploy

This is a static site, so you can deploy the `pdf-splitter` folder to:

- GitHub Pages
- Netlify / Vercel

## Notes

This site loads its PDF/ZIP libraries from CDNs in `index.html`. If you want it to work fully offline, we can vendor the libraries locally.

