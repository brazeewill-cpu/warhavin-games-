package com.herogames.slimewar;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class AssetUrlPolicyTest {
    @Test public void permitsBundledDocumentAndModules() {
        assertTrue(AssetUrlPolicy.allows(AssetUrlPolicy.HOME));
        assertTrue(AssetUrlPolicy.allows("https://appassets.androidplatform.net/assets/site/src/main.js"));
        assertTrue(AssetUrlPolicy.allows("https://appassets.androidplatform.net:443/assets/site/index.html#menu"));
    }

    @Test public void rejectsExternalOrPrivilegedSchemes() {
        for (String url : new String[] { null, "", "about:blank", "javascript:alert(1)",
                "file:///android_asset/site/index.html", "content://appassets.androidplatform.net/assets/site/index.html",
                "http://appassets.androidplatform.net/assets/site/index.html",
                "https://example.com/assets/site/index.html",
                "https://appassets.androidplatform.net.evil.test/assets/site/index.html",
                "https://user@appassets.androidplatform.net/assets/site/index.html",
                "https://appassets.androidplatform.net:8443/assets/site/index.html" }) {
            assertFalse(String.valueOf(url), AssetUrlPolicy.allows(url));
        }
    }

    @Test public void rejectsTraversalEncodingAndOtherAssetRoots() {
        for (String path : new String[] { "/assets/private.txt", "/assets/site/", "/assets/site//index.html",
                "/assets/site/../private.txt", "/assets/site/./index.html", "/assets/site/%2e%2e/private.txt",
                "/assets/site/src%2fmain.js", "/assets/site/index.html?external=1", "/assets/site/a\\b.js" }) {
            assertFalse(path, AssetUrlPolicy.allows("https://appassets.androidplatform.net" + path));
        }
    }
}
