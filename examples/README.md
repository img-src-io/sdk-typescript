# @img-src/sdk examples

Scripts that call the img-src API with this SDK.

## Prerequisites

- Node.js 20 or later
- npm
- An API key with the `imgsrc_` prefix, from https://img-src.io/settings

## Setup

```bash
cp .env.template .env   # then set IMGSRC_API_KEY in .env
npm run build           # builds the SDK in the parent directory and installs the examples
```

## Running an example

```bash
npx tsx getUsage.example.ts
npx tsx uploadImage.example.ts   # uploads ./photo.png; put an image there first
```
