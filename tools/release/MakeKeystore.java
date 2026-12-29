import java.io.IOException;
import java.nio.file.*;
import java.security.SecureRandom;
import java.util.*;

/**
 * Creates the upload key for Google Play, once. Run it through make-keystore.bat (Windows) or make-keystore.sh.
 * The key and its password are written to a folder in your home directory, outside of the project, so they can never end up in Git:
 *   codeforge-keys/upload-key.jks
 *   codeforge-keys/keystore.properties   (read by app/build.gradle.kts)
 */
public class MakeKeystore {
    public static void main(String[] a) throws Exception {
        Path dir = Paths.get(a.length > 0 ? a[0] : System.getProperty("user.home") + "/codeforge-keys").toAbsolutePath().normalize();
        Path key = dir.resolve("upload-key.jks"), props = dir.resolve("keystore.properties");
        if (Files.exists(key) || Files.exists(props)) {
            System.out.println("There is already a key in " + dir + "\nIt was not touched. Use it for every release of the app.");
            return;
        }
        for (Path p = dir; p != null; p = p.getParent())
            if (Files.exists(p.resolve(".git"))) { System.err.println(dir + " is inside a Git repository. Choose a folder outside of it."); System.exit(1); }
        System.out.print("Your name or company, as it should appear in the certificate: ");
        System.out.flush();
        Scanner in = new Scanner(System.in);
        String name = in.hasNextLine() ? in.nextLine().replaceAll("[,=+<>#;\"\\\\]", " ").trim() : "";
        if (name.isEmpty()) name = "CodeForge";

        String abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
        SecureRandom rnd = new SecureRandom();
        StringBuilder pw = new StringBuilder();
        for (int i = 0; i < 28; i++) pw.append(abc.charAt(rnd.nextInt(abc.length())));

        Files.createDirectories(dir);
        String exe = System.getProperty("os.name").startsWith("Windows") ? "keytool.exe" : "keytool";
        ProcessBuilder pb = new ProcessBuilder(Paths.get(System.getProperty("java.home"), "bin", exe).toString(), "-genkeypair",
            "-keystore", key.toString(), "-storetype", "PKCS12", "-alias", "upload", "-keyalg", "RSA", "-keysize", "4096",
            "-validity", "10950", "-dname", "CN=" + name, "-storepass:env", "CF_PW", "-keypass:env", "CF_PW");
        pb.environment().put("CF_PW", pw.toString());
        int code = pb.inheritIO().start().waitFor();
        if (code != 0) { System.err.println("keytool failed (" + code + ")."); System.exit(code); }

        // forward slashes: a backslash is an escape character in .properties files
        Files.write(props, List.of("# Upload key of CodeForge. Keep this folder private and keep a second copy of it.",
            "storeFile=" + key.toString().replace('\\', '/'), "storePassword=" + pw, "keyAlias=upload", "keyPassword=" + pw));
        for (Path p : List.of(key, props))
            try { Files.setPosixFilePermissions(p, java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")); } catch (UnsupportedOperationException | IOException e) { /* Windows */ }
        System.out.println("\nDone. Your key is in " + dir
            + "\n\nNow copy that folder to a second safe place (a USB stick or a password manager)."
            + "\nWithout it you cannot upload updates until Google has reset your upload key.");
    }
}
