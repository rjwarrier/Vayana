import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
import javax.crypto.*;
import javax.crypto.spec.*;

/** Independent Java/JCE fixtures for the Lua/LibreSSL companion implementation. No real credentials. */
class GenerateCryptoFixtures {
    static final String PASSWORD = "companion-test-\u263a";
    static byte[] encrypt(byte[] plaintext, String aad) throws Exception {
        byte[] salt = new byte[16], nonce = new byte[12];
        for (int i=0;i<salt.length;i++) salt[i]=(byte)i;
        for (int i=0;i<nonce.length;i++) nonce[i]=(byte)(32+i);
        var spec = new PBEKeySpec(PASSWORD.toCharArray(), salt, 210000, 256);
        byte[] key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        var cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key,"AES"), new GCMParameterSpec(128,nonce));
        cipher.updateAAD(aad.getBytes(StandardCharsets.UTF_8));
        var output = new ByteArrayOutputStream();
        output.write("VAYANAA1".getBytes(StandardCharsets.US_ASCII)); output.write(1);
        output.write(salt); output.write(nonce); output.write(cipher.doFinal(plaintext));
        Arrays.fill(key,(byte)0); spec.clearPassword();
        return output.toByteArray();
    }
    static String b64(byte[] bytes) { return Base64.getEncoder().encodeToString(bytes); }
    public static void main(String[] args) throws Exception {
        String setup = "{\"format\":\"vayana.github-sync-settings\",\"formatVersion\":1,\"settings\":{\"sync.github_owner\":\"reader\",\"sync.github_repository\":\"library\",\"sync.github_branch\":\"main\",\"sync.github_token\":\"fixture-token-not-real\"}}";
        String pattern = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        byte[] book = pattern.repeat(4000).getBytes(StandardCharsets.UTF_8);
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(book));
        String id = "fixture_asset_id_1234";
        String aad = "vayana.asset.v1:"+id+":"+hash+":"+book.length;
        var zipped = new ByteArrayOutputStream();
        byte[] json = "{\"formatVersion\":1,\"books\":[]}".getBytes(StandardCharsets.UTF_8);
        try (var zip = new ZipOutputStream(zipped)) {
            var entry = new ZipEntry("annotations.json"); entry.setTime(0);
            zip.putNextEntry(entry); zip.write(json); zip.closeEntry();
        }
        String result = "{\"password\":\"companion-test-\\u263a\",\"setup\":\""+b64(encrypt(setup.getBytes(StandardCharsets.UTF_8),"vayana.github-sync-settings.v1"))+"\",\"book\":\""+b64(encrypt(book,aad))+"\",\"bookId\":\""+id+"\",\"bookSha256\":\""+hash+"\",\"bookSize\":"+book.length+",\"pattern\":\""+pattern+"\",\"repeats\":4000,\"zip\":\""+b64(zipped.toByteArray())+"\"}";
        System.out.print(result);
    }
}
