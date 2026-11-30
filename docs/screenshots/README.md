# Hardline screenshots

These screenshots show the app UI in its three themes at a 900 × 700 desktop viewport. They are ready to reuse in documentation and social posts:

## Link preview artwork

![Hardline social link preview artwork](../assets/social-preview.png)

The 1200 × 630 artwork is used by the site's Open Graph and Twitter Card metadata. Its editable SVG source is [`social-preview.svg`](../assets/social-preview.svg).

## Directive (default)

![Hardline in the Directive theme](directive-desktop.png)

## Finch

![Hardline in the Finch theme](finch-desktop.png)

## Construct

![Hardline in the Construct theme](construct-desktop.png)

The queue entries, transfer progress, and `/Users/example/…` download folder are fixture data rendered by the frontend check. They are illustrative and do not represent live transfers or a real user's files.

## Refreshing the screenshots

After changing the interface, run the frontend check and copy its desktop captures here:

```sh
node tests/frontend.cjs
cp target/ui-check/directive-900.png docs/screenshots/directive-desktop.png
cp target/ui-check/finch-900.png docs/screenshots/finch-desktop.png
cp target/ui-check/construct-900.png docs/screenshots/construct-desktop.png
```
