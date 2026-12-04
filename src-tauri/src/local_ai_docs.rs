use super::local_ai::Source;

pub fn search(topic: &str) -> Vec<(Source, String)> {
    // These summaries describe what each publisher documents. Version numbers come from live APIs.
    let pages = [
        (&["neoforge", "неофордж"][..], "NeoForge User Docs", "https://docs.neoforged.net/user/docs/",
         "NeoForge documents installation, profiles, required Java versions, and common client and dedicated-server problems."),
        (&["forge", "фордж"], "Minecraft Forge Documentation", "https://docs.minecraftforge.net/en/latest/gettingstarted/",
         "Forge's developer guide covers the MDK and Gradle setup. Forge builds target specific Minecraft Java versions."),
        (&["quilt", "квилт", "квілт"], "Quilt Client Installation", "https://quiltmc.org/en/install/client/",
         "The Quilt Installer lets players select Minecraft and Quilt Loader versions to create a client profile."),
        (&["fabric", "фабрик", "фабрік"], "Fabric Player Guide", "https://docs.fabricmc.net/players/installing-fabric/",
         "Fabric's player guide explains selecting a Minecraft and Fabric Loader version and installing a launcher profile."),
        (&["paper", "papermc"], "PaperMC Troubleshooting", "https://docs.papermc.io/paper/basic-troubleshooting/",
         "Paper's troubleshooting guide advises checking server startup logs and testing whether plugins are responsible for problems."),
        (&["bedrock", "бедрок", "addon", "аддон"], "Minecraft Bedrock Commands — Microsoft Learn",
         "https://learn.microsoft.com/en-us/minecraft/creator/commands/commands?view=minecraft-bedrock-stable",
         "Microsoft lists Minecraft Bedrock Edition commands, their syntax and required permissions. The reference is for Bedrock Edition."),
        (&["realms", "реалм", "рілм"], "Minecraft Realms", "https://www.minecraft.net/en-us/realms",
         "Mojang documents Realms, its hosted multiplayer service, with separate options for Java and Bedrock editions."),
        (&["outofmemoryerror", "java heap", "memory leak", "утечк", "витік", "heap space"], "Oracle Java Memory Troubleshooting",
         "https://docs.oracle.com/en/java/javase/25/troubleshoot/troubleshooting-memory-leaks.html",
         "Oracle distinguishes Java heap exhaustion, metaspace errors and native allocation failures. Check the OutOfMemoryError detail before changing memory settings."),
        (&["java", "jdk", "jre", "temurin", "джава", "джаву"], "Eclipse Adoptium — Install Temurin", "https://adoptium.net/installation/",
         "Adoptium provides Temurin Java installers and archives by OS and architecture. Select the Java major version required by the application."),
        (&["sodium", "содиум", "содіум"], "Sodium — Project Page", "https://modrinth.com/mod/sodium",
         "Sodium is a rendering optimization mod for Minecraft Java. Check the project's version list for supported Minecraft versions and loaders."),
        (&["iris", "ирис", "іріс", "shader", "шейдер"], "Iris Shaders", "https://irisshaders.dev/",
         "Iris provides shader-pack support for Minecraft Java and is designed to work with Sodium."),
        (&["minecraft server", "java server", "сервер майн", "сервер minecraft"], "Minecraft Java Server — Mojang",
         "https://www.minecraft.net/en-us/download/server",
         "Mojang provides the official Java Edition server JAR and a command for starting it with Java."),
        (&["modrinth", "модринт", "mrpack"], "Modrinth Support", "https://support.modrinth.com/en/",
         "Modrinth publishes support articles for its app, projects, packages and hosting."),
        (&["minecraft launcher", "лаунчер", "launcher error", "minecraft account", "аккаунт майн", "акаунт майн"], "Minecraft Help Center", "https://help.minecraft.net/hc/en-us",
         "Minecraft Support publishes help for launcher, account, installation, and multiplayer issues."),
        (&["driver", "драйвер", "opengl", "видеокарт", "відеокарт"], "Windows Driver Updates — Microsoft Support",
         "https://support.microsoft.com/en-us/windows/hardware/drivers/update-drivers-through-device-manager-in-windows",
         "Microsoft documents Windows Update and Device Manager options for updating or reinstalling a device driver."),
        (&["docker", "докер"], "Docker Engine Documentation", "https://docs.docker.com/engine/",
         "Docker documents Engine installation, container behavior and the relationship between the Docker daemon and CLI."),
        (&["python", "питон", "пітон"], "Python — Errors and Exceptions", "https://docs.python.org/3/tutorial/errors.html",
         "Python's tutorial distinguishes syntax errors from exceptions and explains tracebacks and exception handling."),
        (&["rust", "раст", "cargo", "rustc"], "Rust Compiler Error Index", "https://doc.rust-lang.org/error_codes/",
         "Rust documents compiler diagnostics by code, including examples and explanations for individual errors."),
    ];
    pages
        .into_iter()
        .filter(|(terms, _, _, _)| {
            terms.iter().any(|term| {
                topic.match_indices(term).any(|(i, matched)| {
                    !topic[..i]
                        .chars()
                        .next_back()
                        .is_some_and(char::is_alphanumeric)
                        && (matched.chars().any(|c| !c.is_ascii())
                            || !topic[i + matched.len()..]
                                .chars()
                                .next()
                                .is_some_and(char::is_alphanumeric))
                })
            })
        })
        .map(|(_, title, url, summary)| {
            (
                Source {
                    title: title.into(),
                    url: url.into(),
                },
                summary.into(),
            )
        })
        .collect()
}
