[CmdletBinding()]
param([ValidatePattern('^[0-9][a-zA-Z0-9._-]{0,40}$')][string]$Version = '26.3')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cache = Join-Path $PSScriptRoot 'mojang-source-qa'
$target = Join-Path $root 'frontend/public/game/mojang'
New-Item -ItemType Directory -Force -Path $cache, $target | Out-Null
function Assert-MojangUrl([string]$Address) {
    $uri = [uri]$Address
    if ($uri.Scheme -ne 'https' -or $uri.Host -notin @('piston-meta.mojang.com', 'piston-data.mojang.com', 'launchermeta.mojang.com', 'resources.download.minecraft.net')) { throw 'Unexpected Mojang resource host' }
}
$manifestUrl = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
$manifest = Invoke-RestMethod -Uri $manifestUrl -TimeoutSec 30
$versionEntry = $manifest.versions | Where-Object id -EQ $Version | Select-Object -First 1
if (!$versionEntry) { throw "Minecraft $Version is absent from Mojang's version manifest" }
Assert-MojangUrl $versionEntry.url
$metadataPath = Join-Path $cache ($Version + '.json')
Invoke-WebRequest -Uri $versionEntry.url -OutFile $metadataPath -UseBasicParsing -TimeoutSec 30
if ((Get-FileHash -LiteralPath $metadataPath -Algorithm SHA1).Hash -ine $versionEntry.sha1) { throw 'Version metadata SHA-1 mismatch' }
$metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
$client = $metadata.downloads.client
Assert-MojangUrl $client.url
if ($client.size -gt 128MB) { throw 'Unexpected Minecraft client size' }
$jarPath = Join-Path $cache ($Version + '.jar')
$installed = Join-Path $PSScriptRoot ('download-qa/live-client/' + $Version + '.jar')
if ((Test-Path -LiteralPath $installed) -and (Get-FileHash -LiteralPath $installed -Algorithm SHA1).Hash -ieq $client.sha1) { $jarPath = $installed }
if (!(Test-Path -LiteralPath $jarPath) -or (Get-FileHash -LiteralPath $jarPath -Algorithm SHA1).Hash -ine $client.sha1) {
    Invoke-WebRequest -Uri $client.url -OutFile $jarPath -UseBasicParsing -TimeoutSec 120
}
if ((Get-Item -LiteralPath $jarPath).Length -ne $client.size -or (Get-FileHash -LiteralPath $jarPath -Algorithm SHA1).Hash -ine $client.sha1) { throw 'Client artifact SHA-1/size mismatch' }
$zip = [IO.Compression.ZipFile]::OpenRead($jarPath)
$files = [ordered]@{}
$items = [ordered]@{}
function Read-GameJson([string]$Name) {
    $entry = $zip.GetEntry($Name)
    if (!$entry -or $entry.Length -gt 2MB) { throw "Missing or oversized game data: $Name" }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { return $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
}
function Copy-GameResource([string]$Source, [string]$Relative) {
    if ($files.Contains($Relative)) { return '/game/mojang/' + $Relative }
    $entry = $zip.GetEntry($Source)
    if (!$entry -or $entry.Length -gt 8MB) { throw "Missing or oversized game resource: $Source" }
    $path = Join-Path $target $Relative
    New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
    $inputStream = $entry.Open(); $outputStream = [IO.File]::Create($path)
    try { $inputStream.CopyTo($outputStream) } finally { $inputStream.Dispose(); $outputStream.Dispose() }
    $files[$Relative] = @{ source = $Source; sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
    return '/game/mojang/' + $Relative
}
function Copy-Texture([string]$Name) { return Copy-GameResource ('assets/minecraft/textures/' + $Name + '.png') ($Name + '.png') }
$blocks = @{
    grass_block = @('grass_block_top','grass_block_side','grass_block_side')
    crafting_table = @('crafting_table_top','crafting_table_side','crafting_table_front')
    command_block = @('command_block_back','command_block_side','command_block_front')
    stone = @('stone','stone','stone'); cobblestone = @('cobblestone','cobblestone','cobblestone')
    oak_log = @('oak_log_top','oak_log','oak_log'); oak_planks = @('oak_planks','oak_planks','oak_planks')
    sand = @('sand','sand','sand'); bricks = @('bricks','bricks','bricks')
    bookshelf = @('oak_planks','bookshelf','bookshelf'); furnace = @('furnace_top','furnace_side','furnace_front')
    diamond_ore = @('diamond_ore','diamond_ore','diamond_ore'); emerald_ore = @('emerald_ore','emerald_ore','emerald_ore')
    redstone_ore = @('redstone_ore','redstone_ore','redstone_ore'); gold_ore = @('gold_ore','gold_ore','gold_ore')
    obsidian = @('obsidian','obsidian','obsidian'); netherrack = @('netherrack','netherrack','netherrack')
    end_stone = @('end_stone','end_stone','end_stone'); tnt = @('tnt_top','tnt_side','tnt_side'); snow_block = @('snow','snow','snow')
    piston = @('piston_top','piston_side','piston_side')
}
$sprites = @{ torch='block/torch'; redstone_torch='block/redstone_torch'; ladder='block/ladder'; lever='block/lever'; repeater='item/repeater'; compass='item/compass_16'; clock='item/clock_00' }
function Label-For([string]$Id) {
    $name = $language.PSObject.Properties['item.minecraft.' + $Id]
    if (!$name) { $name = $language.PSObject.Properties['block.minecraft.' + $Id] }
    if ($name) { return [string]$name.Value }; return $Id
}
function Add-Item([string]$Id) {
    if ($items.Contains($Id)) { return }
    if ($Id -notmatch '^[a-z0-9_]+$') { throw 'Unexpected game item identifier' }
    $record = [ordered]@{ name = (Label-For $Id) }
    if ($Id -eq 'grass_block') {
        $record.top = '/game/mojang/derived/grass_top.png'
        $record.side = '/game/mojang/derived/grass_side.png'
        $record.front = $record.side
    } elseif ($blocks.ContainsKey($Id)) {
        $faces = $blocks[$Id]
        $record.top = Copy-Texture ('block/' + $faces[0]); $record.side = Copy-Texture ('block/' + $faces[1]); $record.front = Copy-Texture ('block/' + $faces[2])
    } elseif ($Id -eq 'chest') {
        $record.top = '/game/mojang/derived/chest_top.png'; $record.side = '/game/mojang/derived/chest_side.png'; $record.front = '/game/mojang/derived/chest_front.png'
    } else {
        $texture = 'item/' + $Id
        if ($sprites.ContainsKey($Id)) { $texture = $sprites[$Id] }
        $record.image = Copy-Texture $texture
    }
    $items[$Id] = $record
}
$tagExamples = @{ planks='oak_planks'; wooden_tool_materials='oak_planks'; stone_tool_materials='cobblestone'; stone_crafting_materials='cobblestone'; iron_tool_materials='iron_ingot'; diamond_tool_materials='diamond'; golden_tool_materials='gold_ingot'; coals='coal' }
function Ingredient-Id($Value) {
    if ($Value -is [array]) { return Ingredient-Id $Value[0] }
    if ($Value -isnot [string]) {
        if ($Value.item) { return Ingredient-Id $Value.item }
        if ($Value.tag) { return Ingredient-Id ('#' + $Value.tag) }
        throw 'Unsupported recipe ingredient'
    }
    if ($Value.StartsWith('#minecraft:')) {
        $tag = $Value.Substring(11)
        if (!$tagExamples.ContainsKey($tag)) { throw "No representative for recipe tag $tag" }
        return $tagExamples[$tag]
    }
    if (!$Value.StartsWith('minecraft:')) { throw 'Unsupported recipe namespace' }
    return $Value.Substring(10)
}
try {
    Assert-MojangUrl $metadata.assetIndex.url
    $indexPath = Join-Path $cache 'asset-index.json'
    Invoke-WebRequest -Uri $metadata.assetIndex.url -OutFile $indexPath -UseBasicParsing -TimeoutSec 30
    if ((Get-FileHash -LiteralPath $indexPath -Algorithm SHA1).Hash -ine $metadata.assetIndex.sha1) { throw 'Asset index SHA-1 mismatch' }
    $assetIndex = Get-Content -LiteralPath $indexPath -Raw | ConvertFrom-Json
    $languageAsset = $assetIndex.objects.PSObject.Properties['minecraft/lang/ru_ru.json'].Value
    if ($languageAsset.hash -notmatch '^[a-f0-9]{40}$' -or $languageAsset.size -gt 2MB) { throw 'Unexpected language asset' }
    $languageUrl = 'https://resources.download.minecraft.net/' + $languageAsset.hash.Substring(0,2) + '/' + $languageAsset.hash
    $languagePath = Join-Path $cache 'ru_ru.json'
    Invoke-WebRequest -Uri $languageUrl -OutFile $languagePath -UseBasicParsing -TimeoutSec 30
    if ((Get-FileHash -LiteralPath $languagePath -Algorithm SHA1).Hash -ine $languageAsset.hash) { throw 'Language asset SHA-1 mismatch' }
    $language = Get-Content -LiteralPath $languagePath -Raw | ConvertFrom-Json
    foreach ($id in $blocks.Keys) { Add-Item $id }
    Add-Item 'chest'
    foreach ($entry in $zip.Entries) {
    }
    $recipeIds = @('stick','torch','crafting_table','ladder','bucket','paper','golden_apple','book','flint_and_steel','bow','arrow','fishing_rod','compass','clock','iron_door','oak_boat','oak_sign','chest','furnace','tnt','redstone_torch','lever','repeater','piston','bookshelf')
    foreach ($material in @('wooden','stone','iron','diamond')) { foreach ($tool in @('sword','pickaxe','axe','shovel','hoe')) { $recipeIds += $material + '_' + $tool } }
    foreach ($material in @('iron','diamond')) { foreach ($armor in @('helmet','chestplate','leggings','boots')) { $recipeIds += $material + '_' + $armor } }
    $recipes = @()
    foreach ($id in $recipeIds) {
        $source = 'data/minecraft/recipe/' + $id + '.json'
        $recipe = Read-GameJson $source
        $grid = [object[]]::new(9)
        $shapeless = $recipe.type -eq 'minecraft:crafting_shapeless'
        if ($shapeless) {
            for ($i = 0; $i -lt $recipe.ingredients.Count; $i++) { $grid[$i] = Ingredient-Id $recipe.ingredients[$i] }
        } elseif ($recipe.type -eq 'minecraft:crafting_shaped') {
            for ($row = 0; $row -lt $recipe.pattern.Count; $row++) {
                $line = [string]$recipe.pattern[$row]
                for ($column = 0; $column -lt $line.Length; $column++) {
                    if ($line[$column] -ne ' ') { $grid[$row * 3 + $column] = Ingredient-Id $recipe.key.PSObject.Properties[[string]$line[$column]].Value }
                }
            }
        } else { throw "Unsupported recipe type: $id" }
        $resultId = ([string]$recipe.result.id).Replace('minecraft:', '')
        Add-Item $resultId
        $ingredients = @($grid | Where-Object { $null -ne $_ } | Select-Object -Unique)
        foreach ($ingredient in $ingredients) { Add-Item $ingredient }
        $filled = @($grid | Where-Object { $null -ne $_ }).Count
        $difficulty = if ($filled -le 3 -and $ingredients.Count -le 2) { 1 } elseif ($filled -le 6 -and $ingredients.Count -le 3) { 2 } else { 3 }
        $count = if ($recipe.result.count) { [int]$recipe.result.count } else { 1 }
        $recipes += @{ id=$id; name=(Label-For $resultId); result=$resultId; count=$count; grid=$grid; shapeless=$shapeless; difficulty=$difficulty; source=$source }
    }
    foreach ($name in @('block/grass_block_top','block/grass_block_side','block/grass_block_side_overlay','colormap/grass')) { $null = Copy-Texture $name }
    $colormap = [Drawing.Bitmap]::new((Join-Path $target 'colormap/grass.png'))
    $grassSide = [Drawing.Bitmap]::new((Join-Path $target 'block/grass_block_side.png'))
    try {
        $tint = $colormap.GetPixel(127,127)
        foreach ($face in @('top','side')) {
            $source = if ($face -eq 'top') { 'block/grass_block_top.png' } else { 'block/grass_block_side_overlay.png' }
            $texture = [Drawing.Bitmap]::new((Join-Path $target $source))
            $bitmap = [Drawing.Bitmap]::new(16,16,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            try {
                for ($y=0; $y -lt 16; $y++) { for ($x=0; $x -lt 16; $x++) {
                    $pixel = $texture.GetPixel($x,$y)
                    $texture.SetPixel($x,$y,[Drawing.Color]::FromArgb($pixel.A,[int]($pixel.R*$tint.R/255),[int]($pixel.G*$tint.G/255),[int]($pixel.B*$tint.B/255)))
                } }
                if ($face -eq 'side') { $graphics.DrawImageUnscaled($grassSide,0,0) }
                $graphics.DrawImageUnscaled($texture,0,0)
                $relative = 'derived/grass_' + $face + '.png'
                $path = Join-Path $target $relative
                New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
                $bitmap.Save($path,[Drawing.Imaging.ImageFormat]::Png)
                $files[$relative] = @{ source=('assets/minecraft/textures/'+$source); colormap='assets/minecraft/textures/colormap/grass.png'; tintPixel=@(127,127); base= $(if ($face -eq 'side') {'assets/minecraft/textures/block/grass_block_side.png'} else {$null}); sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
            } finally { $graphics.Dispose(); $bitmap.Dispose(); $texture.Dispose() }
        }
    } finally { $colormap.Dispose(); $grassSide.Dispose() }
    foreach ($name in @('minecraft','edition')) { $null = Copy-Texture ('gui/title/' + $name) }
    $null = Copy-Texture 'gui/title/background/panorama_0'
    $null = Copy-GameResource 'assets/minecraft/textures/entity/player/wide/steve.png' 'skin/steve.png'
    $null = Copy-GameResource 'assets/minecraft/textures/entity/player/slim/steve.png' 'skin/steve_slim.png'
    $null = Copy-Texture 'entity/chest/normal'
    $chest = [Drawing.Image]::FromFile((Join-Path $target 'entity/chest/normal.png'))
    try {
        $chestFaces = @{
            chest_top = ,@(14,0,14,14,1,1)
            chest_side = @(@(0,14,14,5,1,0), @(0,33,14,10,1,5))
            chest_front = @(@(14,14,14,5,1,0), @(14,33,14,10,1,5), @(1,1,2,4,7,3))
        }
        foreach ($name in $chestFaces.Keys) {
            $bitmap = [Drawing.Bitmap]::new(16,16,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            try {
                $graphics.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceCopy
                foreach ($part in $chestFaces[$name]) {
                    $sourceRect = [Drawing.Rectangle]::new($part[0],$part[1],$part[2],$part[3])
                    $destinationRect = [Drawing.Rectangle]::new($part[4],$part[5],$part[2],$part[3])
                    $graphics.DrawImage($chest,$destinationRect,$sourceRect,[Drawing.GraphicsUnit]::Pixel)
                }
                $relative = 'derived/' + $name + '.png'
                $path = Join-Path $target $relative
                New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
                $bitmap.Save($path,[Drawing.Imaging.ImageFormat]::Png)
                $files[$relative] = @{ source='assets/minecraft/textures/entity/chest/normal.png'; crops=$chestFaces[$name]; sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
            } finally { $graphics.Dispose(); $bitmap.Dispose() }
        }
    } finally { $chest.Dispose() }
    $catalog = @{ version=$Version; metadataUrl=$versionEntry.url; clientUrl=$client.url; clientSha1=$client.sha1; items=$items; recipes=$recipes }
    [IO.File]::WriteAllText((Join-Path $root 'frontend/src/lib/minecraft-assets.json'), ($catalog | ConvertTo-Json -Depth 15), [Text.UTF8Encoding]::new($false))
    $provenance = @{ version=$Version; manifestUrl=$manifestUrl; metadataUrl=$versionEntry.url; metadataSha1=$versionEntry.sha1; clientUrl=$client.url; clientSha1=$client.sha1; languageUrl=$languageUrl; languageSha1=$languageAsset.hash; files=$files }
    [IO.File]::WriteAllText((Join-Path $target 'SOURCES.json'), ($provenance | ConvertTo-Json -Depth 10), [Text.UTF8Encoding]::new($false))
    Write-Output ("Verified Minecraft {0}: {1} items, {2} recipes, {3} resources." -f $Version, $items.Count, $recipes.Count, $files.Count)
} finally { $zip.Dispose() }
