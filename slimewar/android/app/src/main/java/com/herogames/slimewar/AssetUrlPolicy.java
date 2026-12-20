package com.herogames.slimewar;

import java.net.URI;
import java.net.URISyntaxException;

/** Only the packaged, unescaped asset path is a permitted WebView origin. */
final class AssetUrlPolicy {
    static final String HOME = "https://appassets.androidplatform.net/assets/site/index.html";
    private static final String PREFIX = "/assets/site/";

    private AssetUrlPolicy() { }

    static boolean allows(String value) {
        if (value == null) return false;
        try {
            URI uri = new URI(value);
            if (!"https".equals(uri.getScheme())
                    || !"appassets.androidplatform.net".equals(uri.getHost())
                    || uri.getRawUserInfo() != null
                    || (uri.getPort() != -1 && uri.getPort() != 443)
                    || uri.getRawQuery() != null) return false;
            String path = uri.getRawPath();
            if (path == null || !path.startsWith(PREFIX)) return false;
            String relative = path.substring(PREFIX.length());
            if (relative.isEmpty()) return false;
            // Built filenames are ASCII. Encoded separators/dot segments are never needed.
            for (String segment : relative.split("/", -1)) {
                if (segment.isEmpty() || segment.equals(".") || segment.equals("..")
                        || !segment.matches("[A-Za-z0-9_.-]+")) return false;
            }
            return true;
        } catch (URISyntaxException ignored) {
            return false;
        }
    }
}
