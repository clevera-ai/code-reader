/**
 * Files that are never read, decided by their path alone. A file no rule names goes on to the next checks
 * (`left-out-by-content.ts`, `left-out-by-place.ts`); what passes those may be read by a model.
 *
 * The first rule that matches gives the reason. Rules here must be true wherever the file lies. A name that can also be part
 * of a product, such as `docs`, `storage` or `scripts`, does not belong here but in `left-out-by-place.ts`.
 */
import type { LeftOutReason } from "../types.ts";

interface Rule {
  reason: LeftOutReason;
  because: string;
  path: RegExp;
}

/** Matches a file name that ends in one of these extensions. */
function endsIn(extensions: string): RegExp {
  return new RegExp(`\\.(?:${extensions.trim().split(/\s+/).join("|")})$`, "i");
}

/** Matches a file with exactly one of these names, in any folder. */
function named(names: string): RegExp {
  const escaped = names
    .trim()
    .split(/\s+/)
    .map((name) => name.replace(/[.+]/g, "\\$&").replace(/\*/g, "[^/]*"));
  return new RegExp(`(?:^|/)(?:${escaped.join("|")})$`, "i");
}

/** Matches everything inside a folder with one of these names, wherever it lies. */
function inside(folders: string): RegExp {
  return new RegExp(`(?:^|/)(?:${folders.trim().split(/\s+/).join("|")})/`, "i");
}

export const RULES: Rule[] = [
  {
    reason: "secret or key file",
    because: "keys, certificates and password stores",
    path: endsIn(
      "pem key p8 p12 pfx crt cer der csr jks keystore kdb kdbx gpg asc pgp ppk ovpn tfvars tfstate enc age secret",
    ),
  },
  {
    reason: "secret or key file",
    because:
      "files whose name says they hold a password or key; code with such a name is read, with secrets hidden",
    path: named(`
      *.env env.local env.production htpasswd id_rsa* id_dsa* id_ecdsa* id_ed25519* netrc pgpass
      secret.json secret.yml secret.yaml secret.toml secret.properties secret.xml secret.ini
      secrets.json secrets.yml secrets.yaml secrets.toml secrets.properties secrets.xml secrets.ini
      credentials credentials.json credentials.yml credentials.yaml credentials.xml credentials.ini
      service-account*.json service_account*.json serviceaccount*.json client_secret*.json
      google-services.json googleservice-info.plist local.properties local_settings.py wp-config.php database.yml
    `),
  },
  { reason: "hidden file", because: "settings of tools, and .env files", path: /(?:^|\/)\.[^/]+/ },
  {
    reason: "data file",
    because: "may hold customer data",
    path: endsIn(`
      sql sqlite sqlite3 db db3 mdb accdb dump bak backup csv tsv psv parquet avro orc feather ndjson jsonl ldif vcf ics eml msg mbox
      log har pcap xls xlsx xlsm ods numbers geojson gpx kml shp dbf ipynb rdb dat data srt vtt
    `),
  },
  {
    reason: "dependency",
    because: "other people's code, installed by a package manager",
    path: inside(`
      node_modules bower_components jspm_packages pods carthage site-packages virtualenv elm-stuff
      third_party third-party thirdparty
    `),
  },
  {
    reason: "dependency",
    because: "browser libraries copied into the folder of public files",
    path: /(?:^|\/)(?:(?:assets|static|public|wwwroot|js|javascripts|css)\/(?:vendors?|plugins\/npm)|wwwroot\/lib(?:_npm)?)\//i,
  },
  {
    reason: "dependency",
    because: "lists of installed versions",
    path: named(`
      *.lock *.lockb *.lockfile package-lock.json npm-shrinkwrap.json pnpm-lock.yaml packages.lock.json go.sum package.resolved
      gradle-wrapper.properties
    `),
  },
  {
    reason: "generated",
    because: "written by a tool, named so by convention",
    path: /(?:\.(?:min\.(?:js|css|mjs)|map|snap|d\.[cm]?ts|g\.(?:dart|cs|i\.cs)|freezed\.dart|gr\.dart|mocks\.dart|pb\.(?:go|cc|h|dart|gw\.go)|pbgrpc\.dart|designer\.(?:cs|vb)|(?:gen|generated)\.\w+)|_pb2(?:_grpc)?\.pyi?|_generated\.\w+|(?:^|\/)__generated__\/.*)$/i,
  },
  {
    reason: "test",
    because: "named as a test by the conventions of its language",
    path: /(?:[._-](?:test|tests|spec|specs|e2e|cy|stories|story)\.(?:[cm]?[jt]sx?|vue|svelte|dart|php|rb|py|ex|exs|clj|snap)|_test\.(?:go|py|rb|exs?|dart|cc|cpp)|(?:^|\/)(?:test_[^/]+|conftest)\.py|[a-z0-9_](?:Test|Tests|TestCase|IT)\.(?:java|kt|kts|groovy|scala|cs|swift|php|vb|fs|m|mm)|[a-z0-9_]Spec\.(?:groovy|scala))$/,
  },
  {
    reason: "test",
    because: "folders only test tools use",
    path: inside(
      "__tests__ __mocks__ __fixtures__ __snapshots__ testdata androidTest testFixtures cypress e2e playwright",
    ),
  },
  {
    reason: "infrastructure",
    because: "how the app is built and run, not what it does",
    path: endsIn(`
      tf hcl nix sh bash zsh fish bat cmd ps1 psm1 mk mak cmake gradle gradle.kts csproj fsproj vbproj vcxproj sln slnx proj props targets
      pbxproj xcconfig xcscheme xcworkspacedata entitlements podspec gemspec cabal bazel bzl gn gni spec rc iss nsi wxs service bicep
      dockerfile nuspec ruleset pro pri
    `),
  },
  {
    reason: "infrastructure",
    because: "build and server files with a fixed name",
    path: named(`
      dockerfile* containerfile* docker-compose*.yml docker-compose*.yaml compose*.yml compose*.yaml makefile gnumakefile cmakelists.txt
      jenkinsfile vagrantfile procfile brewfile rakefile gemfile podfile fastfile appfile matchfile guardfile capfile build workspace justfile
      gradlew mvnw artisan nginx.conf supervisord.conf vercel.json netlify.toml fly.toml render.yaml app.yaml serverless.yml
      azure-pipelines*.yml cloudbuild*.yaml bitbucket-pipelines.yml appspec.yml buildspec.yml chart.yaml skaffold.yaml kustomization.yaml
    `),
  },
  {
    reason: "infrastructure",
    because:
      "project files and settings of developer tools; the reader itself uses a few of them to find the apps",
    path: named(`
      package.json composer.json tsconfig*.json jsconfig*.json angular.json nx.json project.json turbo.json lerna.json rush.json deno.json
      deno.jsonc biome.json* renovate.json components.json babel.config.* metro.config.* jest.config.* jest.setup.* vitest.config.*
      vitest.setup.* vitest.workspace.* vite.config.* webpack*.js webpack*.ts webpack.*.js rollup.config.* rolldown.config.* esbuild*.js
      esbuild*.mjs esbuild*.ts tsup.config.* tsdown.config.* gulpfile.* gruntfile.* postcss.config.* tailwind.config.* eslint.config.*
      prettier.config.* stylelint.config.* commitlint.config.* lint-staged.config.* karma.conf.* playwright.config.* cypress.config.*
      next.config.* nuxt.config.* svelte.config.* astro.config.* drizzle.config.* knip.* tslint.json phpunit*.xml phpcs.xml* psalm.xml
      phpstan*.neon pom.xml build.xml cargo.toml pyproject.toml setup.py setup.cfg tox.ini mypy.ini pytest.ini pipfile
      pubspec.yaml analysis_options.yaml package.swift go.mod go.work mix.exs global.json nuget.config directory.build.*
      proguard*.pro checkstyle*.xml detekt*.yml detekt*.xml swiftlint.yml crowdin.yml codecov.yml mkdocs.yml pnpm-workspace.yaml manifest.in
    `),
  },
  {
    reason: "documentation",
    because: "written for people, and often out of date; facts must come from the code",
    path: endsIn(
      "md mdx markdown rst adoc asciidoc org tex txt rtf doc docx odt pdf pages ppt pptx key epub man 1 po~",
    ),
  },
  {
    reason: "documentation",
    because:
      "notices without an extension; `SecuritySettings.php` or `changelog_page.dart` is a screen like any other",
    path: /(?:^|\/)(?:readme|licen[sc]e|copying|notice|authors|contributors|maintainers|changelog|changes|history|news|security|codeowners|version|todo)[^./]*$/i,
  },
  {
    reason: "binary",
    because: "pictures, sound, fonts, archives and programs",
    path: endsIn(`
      png jpg jpeg gif webp avif ico icns bmp tif tiff heic psd ai sketch fig xd eps mp3 mp4 m4a m4v mov avi webm mkv wav ogg oga flac aac caf
      riv lottie ttf otf woff woff2 eot zip gz tgz bz2 xz 7z rar tar jar war ear aar apk aab ipa dmg pkg msi exe dll so dylib a o lib obj pdb
      class pyc wasm bin node nib car mo gmo onnx tflite pt h5 pkl npy glb gltf fbx blend stl usdz mlmodel xcf cur ani swf traineddata
    `),
  },
  {
    reason: "not source code",
    because: "looks only: styles, drawings and effects",
    path: endsIn(
      "css scss sass less styl pcss svg xsl xslt dtd xsd wsdl glsl vert frag hlsl metal wgsl shader tmlanguage patch diff rej orig webmanifest",
    ),
  },
  {
    reason: "not source code",
    because: "a file without an extension is a notice, a data file or a small script, and nothing says which",
    path: /(?:^|\/)[^./]+$/,
  },
  {
    reason: "not source code",
    because: "lists of pictures in an Apple project",
    path: /\.(?:xcassets|appiconset|imageset|icon)\//i,
  },
  {
    reason: "database migration",
    because: "a past step, not how the app works now; named by date or number",
    path: /(?:^|\/)(?:db|database|migrations?|migrate|alembic|versions)\/(?:[^/]+\/)*(?:V?\d{3,}[-_.][^/]*|\d{8,}[^/]*|[0-9a-f]{12}_[^/]*)$/i,
  },
];

/** A folder's own project file is read by the reader itself, never by a model; see `apps.ts`. */
export function leftOutByPath(path: string): LeftOutReason | null {
  return RULES.find((rule) => rule.path.test(path))?.reason ?? null;
}
