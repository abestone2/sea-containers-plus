This is a personal fork of Jonathan Kingston's [Sea Containers](https://addons.mozilla.org/en-GB/firefox/addon/sea-containers/?src=search) extension. I specified the modifications and tested the results, but all the new code was written by ChatGPT. I'm making it available in case anyone else finds it useful. I can't promise any support or continued maintenance.

Credit for the favicon, from the original extension:

- https://thenounproject.com/search/?q=container&i=715166


## Custom favicons (0.14.0)

Right-click a web tab’s title, choose **Set Custom Favicon…**, and select a local image (a square PNG of at least 32 × 32 pixels works well). Choose another image the same way to replace it. **Remove Custom Favicon** restores the usual sidebar icon.

The preference applies to the exact hostname across containers and windows, including unloaded tabs. For example, www.example.org and example.org have separate settings. PDFs keep the PDF badge. This changes only the sidebar. The extension stores the chosen hostname and a 32 × 32 PNG locally until removed, separately from its automatic cache.
