# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.8.0] - 2027-01-01

### Features

- **stream:** export WFReadable, WFTransform and WFWritable ([530c47a](https://github.com/MichaelKreil/work-faster/commit/530c47a2d4c6b9460965e4ea9201a7e0b4fd1cc8))
- **csv:** support quoted fields, more file styles and warnings ([36ac3e6](https://github.com/MichaelKreil/work-faster/commit/36ac3e68e631ca9dd3cfcc1b3edc243e73b5b79c))

### Bug Fixes

- **spawn:** prevent deadlock when output is read slowly ([b7113ca](https://github.com/MichaelKreil/work-faster/commit/b7113ca9f681a9641e5a4a7150988d04548508f9))
- **stream:** report errors and early closes instead of crashing or hanging ([ccdf357](https://github.com/MichaelKreil/work-faster/commit/ccdf35700069c2977a22767b1ace97eb170d4e4b))
- **split:** split UTF-16 text at whole characters and enforce maxLineSize ([d59d310](https://github.com/MichaelKreil/work-faster/commit/d59d310a854b19ccacaa99f3fdb7275a15af93ba))
- **for-each-async:** close the iterator after a failed callback ([75119da](https://github.com/MichaelKreil/work-faster/commit/75119da4c71ace2381efb2f4bf6e322aa00cca16))
- **parser:** accept Windows line endings and a byte order mark in NDJSON ([dee459d](https://github.com/MichaelKreil/work-faster/commit/dee459daf20972bb590450b29c3a0330dafdfbbc))
- **wrapper:** return already wrapped streams unchanged from wrap() ([091331b](https://github.com/MichaelKreil/work-faster/commit/091331b2c7938c7e121fafd6f629ec21f8a77193))
- **progress-bar:** estimate the ETA reliably despite pauses and speed changes ([6b3a5c4](https://github.com/MichaelKreil/work-faster/commit/6b3a5c4cf24569458413b4406f5af17a8ecf2b67))

### Documentation

- **changelog:** remove released entries from Unreleased ([e54dc10](https://github.com/MichaelKreil/work-faster/commit/e54dc10f6096d81494075a76ba989ea0cfcfeb27))

### Build System

- remove unused ts-node and tsx ([beb7769](https://github.com/MichaelKreil/work-faster/commit/beb77692f6819ccd2557fdaecaa46ada65fae822))

### CI/CD

- **dependabot:** hold back TypeScript major updates ([76ae6d8](https://github.com/MichaelKreil/work-faster/commit/76ae6d863d1aa00ea37e7e33deb13e8a16019175))
- test on Node 26 and avoid duplicate runs ([f05974a](https://github.com/MichaelKreil/work-faster/commit/f05974a22227b90952efa3777b7af362f582f36e))

### Chores

- update devDependencies to latest versions ([4c6b4ad](https://github.com/MichaelKreil/work-faster/commit/4c6b4ad3af5590f8e87fe343bb4d9f48d28b4201))
- update devDependencies to latest versions ([eb14f96](https://github.com/MichaelKreil/work-faster/commit/eb14f96becc7e1d530aec19e9b55abe2bf90de5e))

## [2.7.2] - 2026-10-11

### Chores

- update devDependencies to latest versions for improved stability and features ([33b3d79](https://github.com/MichaelKreil/work-faster/commit/33b3d799e58966f0dc387748186054366c63f8a0))

## [2.7.1] - 2026-09-03

### Chores

- update devDependencies to latest versions ([a845ba6](https://github.com/MichaelKreil/work-faster/commit/a845ba635bd0f52d050da7e3ced6914f81573afe))

## [2.7.0] - 2026-08-05

### Features

- enhance forEachAsync to handle empty CPU reports and ensure minimum concurrency ([a8feb0c](https://github.com/MichaelKreil/work-faster/commit/a8feb0c0adc6b51574e8ef2ef3deb31f9c30e187))
- append truncated trailing multi-byte char to the last line in split and splitFast functions ([3602ef3](https://github.com/MichaelKreil/work-faster/commit/3602ef3dc59a8872b5923b2986d7c73eb4fc4c9a))
- enhance WFWritable to handle tail streams and propagate errors correctly ([4ac4eee](https://github.com/MichaelKreil/work-faster/commit/4ac4eee642014972443c54cb71b4c961e6c3af42))
- enhance pipeline to ensure destination closure before resolving and update WFWritable tail property visibility ([643d71d](https://github.com/MichaelKreil/work-faster/commit/643d71d9b0a5c5780132d09a4142484878f29431))
- implement redirect handling in read function with maxRedirects option ([ab23d2e](https://github.com/MichaelKreil/work-faster/commit/ab23d2ea3e8e407373ce43d56f9c35b8915effbb))
- enhance ProgressBar to handle non-TTY output and improve logging behavior ([806bef0](https://github.com/MichaelKreil/work-faster/commit/806bef0bd5d96866a748220d21123f1e8a39f4e6))
- add native zstd support and fallback for older Node versions in compression functions ([bab65ee](https://github.com/MichaelKreil/work-faster/commit/bab65ee23ec4ab28dee49ce8e47d1bdc4b732201))
- implement stderr tailing for long output in spawn function ([846f352](https://github.com/MichaelKreil/work-faster/commit/846f35268da6e9fa29f1492565964009addd0a3b))
- add tests for forEachAsync rejection behavior and update documentation on callback handling ([3a22140](https://github.com/MichaelKreil/work-faster/commit/3a221404a09d41dfef9974c4fcb066040969d97a))
- update formatting check command in CI and package.json scripts ([02813f0](https://github.com/MichaelKreil/work-faster/commit/02813f0121772d383d77208789b41d68d4ee5bd9))
- add MIT License file to the repository ([6cf86a3](https://github.com/MichaelKreil/work-faster/commit/6cf86a3022a18aec71cb567db3a1e3efff916a0a))
- simplify ESLint configuration by removing unused globals and project settings ([66ea9ac](https://github.com/MichaelKreil/work-faster/commit/66ea9ace882cbb5bc408d3166237a3ea4f7a77ee))
- update tsconfig.build.json to include types for node and improve build error handling ([1252367](https://github.com/MichaelKreil/work-faster/commit/1252367c667c9dc28a2bf5043fd8e94af4201a4b))
- update README.md to include mapAsync function and enhance ProgressBar documentation ([5ad2904](https://github.com/MichaelKreil/work-faster/commit/5ad2904ae4577ffc20af5e81eae00f200a958375))

### Build System

- **deps:** bump actions/setup-node in the github-action group ([676f1df](https://github.com/MichaelKreil/work-faster/commit/676f1dfa26e0d5e7ece3f2cde1cb429d38a38261))

### Chores

- update devDependencies and package settings ([b704565](https://github.com/MichaelKreil/work-faster/commit/b70456523178c01d23dfc9992f8b3dd7cdc587fb))

## [2.6.0] - 2026-07-08

### Breaking Changes

- require Node 22+ ([b1d8838](https://github.com/MichaelKreil/work-faster/commit/b1d88381fa3a369115f90f0ee425e23b480aacae))

### Features

- **progress-bar:** add success flag to close() ([80ac7d3](https://github.com/MichaelKreil/work-faster/commit/80ac7d3d65a636fc9fe78e74b8a53e30a6a0037e))
- enhance write and end methods to handle stream errors and backpressure ([3db1d40](https://github.com/MichaelKreil/work-faster/commit/3db1d4055c500d69e052ec22a96225084d92c44b))
- update WFTransform and WFWritable to accept generic input types, enhancing flexibility in stream processing ([35bd3be](https://github.com/MichaelKreil/work-faster/commit/35bd3beb4d881dd31a56dff98a4135d9db750a81))
- preserve empty lines in 'lines' format for readDataFile and parser functions ([26947f2](https://github.com/MichaelKreil/work-faster/commit/26947f2c87a33cfe193d99280656bc08ea62e59f))
- handle zero total in ProgressBar to prevent NaN and ensure correct logging ([49e2f83](https://github.com/MichaelKreil/work-faster/commit/49e2f83da0839caf1932e9087fd4ba62cc74180d))
- enhance CSV/TSV parser documentation to clarify limitations on quoted fields and separator handling ([6199152](https://github.com/MichaelKreil/work-faster/commit/6199152298417b5a9b975f623fe6b338b19a0034))
- finalize progress bar on stream error to maintain accurate progress reporting ([e47feb3](https://github.com/MichaelKreil/work-faster/commit/e47feb368661d719458c8d66472b9f75161acfcf))
- update changelog with new features and bug fixes for for-each-async, stream handling, parser improvements, and progress bar finalization ([f5a580a](https://github.com/MichaelKreil/work-faster/commit/f5a580ab82d4463521c76a68e6ed668ecc023e43))

### Bug Fixes

- **read:** handle HTTP errors and non-2xx responses ([653965d](https://github.com/MichaelKreil/work-faster/commit/653965dc453518429522f6244ce7264e307e0beb))
- **spawn:** honor backpressure and only fail on non-zero exit ([8a5cd9a](https://github.com/MichaelKreil/work-faster/commit/8a5cd9acbef2170f18c289cf3733c197f761ff81))
- **merge:** propagate destroy to inner streams in DuplexWrapper ([1fe1a65](https://github.com/MichaelKreil/work-faster/commit/1fe1a65aff517949d59c56af7947cbc23df1fe9d))
- **progress-bar:** avoid Infinity speed when updates share a millisecond ([2d05756](https://github.com/MichaelKreil/work-faster/commit/2d0575672f274730e42b95a412095917eed4c64b))
- **split:** plumb encoding through splitFast and use StringDecoder ([3bc5cae](https://github.com/MichaelKreil/work-faster/commit/3bc5caee648026fb263181c33d31264d3d0ba955))
- **pipeline:** reject when an intermediate stream errors ([4f07a95](https://github.com/MichaelKreil/work-faster/commit/4f07a95df598dda752affde017ac0c24622dfeb9))
- **read:** add idle timeout for HTTP requests ([1b5a8c4](https://github.com/MichaelKreil/work-faster/commit/1b5a8c4c423555e17cff47a15f776f064457c1b8))
- **split:** cap unbounded line size in splitFast ([3a5241b](https://github.com/MichaelKreil/work-faster/commit/3a5241bd1ec5cbbd9a364c8e123441ba2df6680f))
- **progress-bar:** anchor next update on now, not last target ([1d43256](https://github.com/MichaelKreil/work-faster/commit/1d43256855303f185aa15d82e0799cb7505ef12f))
- **progress-bar:** don't write to stderr from the constructor ([fd5466b](https://github.com/MichaelKreil/work-faster/commit/fd5466bd63386bb941157720d28830f810373be9))
- **split:** tear down asLines splitter when consumer breaks early ([9c11a9b](https://github.com/MichaelKreil/work-faster/commit/9c11a9b657cedbf95b85eb67e71b088885f8e7c4))
- **compress:** use byte-mode passthrough for 'none' ([55b6d8c](https://github.com/MichaelKreil/work-faster/commit/55b6d8c47d2d51aadd765b6df7d341705d36cca4))
- **spawn:** treat signal-killed children as failures ([a5c0144](https://github.com/MichaelKreil/work-faster/commit/a5c0144f80a6d37325daa2cb12fe4b5e45ccde8b))
- **merge:** honor backpressure in DuplexWrapper._read ([549e41d](https://github.com/MichaelKreil/work-faster/commit/549e41d4aa30e5f4612b30a5c699246b7843283b))
- **split:** apply maxLineSize cap to splitSlow as well ([3c0262a](https://github.com/MichaelKreil/work-faster/commit/3c0262a80883479d1755a100ed9afa01028aaff6))
- **forEachAsync:** serialize iterator pulls ([136e61b](https://github.com/MichaelKreil/work-faster/commit/136e61b22d3890524346287dec8795258a3c8fbe))
- **pipeline:** destroy surviving stages on first error ([dfb5f7d](https://github.com/MichaelKreil/work-faster/commit/dfb5f7d28efd6f512308fe49bb063a994aff184f))
- **compress:** validate level against per-algorithm range ([db7c24e](https://github.com/MichaelKreil/work-faster/commit/db7c24ebd9cd9644ddccc12bbbebb6ab08a57f71))
- **spawn:** swallow EPIPE on stdin write so early exits succeed ([6f36e14](https://github.com/MichaelKreil/work-faster/commit/6f36e1473a15ebbf3bf6149adbe55941c6b47113))
- correct script names for formatting in package.json ([b14b40f](https://github.com/MichaelKreil/work-faster/commit/b14b40ffc2895f665295c3df78ed5123202fc3ad))

### Code Refactoring

- update release and upgrade scripts in package.json ([27248af](https://github.com/MichaelKreil/work-faster/commit/27248afc54c58007ddf6058560e5b908b2de1e51))
- drop spurious awaits on compress/decompress ([c738f55](https://github.com/MichaelKreil/work-faster/commit/c738f55b7d7ff67dff35709c394b0406106559f1))
- simplify type definition for WFTransformSource ([fa45130](https://github.com/MichaelKreil/work-faster/commit/fa451308632ec26ab9241efbf8853d48c7680f5a))

### Documentation

- align data_file_reader and README with actual API ([9c10ab2](https://github.com/MichaelKreil/work-faster/commit/9c10ab21f6ba2931e34907471e013570a0177b40))
- **changelog:** add Unreleased section for the recent fix batches ([07a42d4](https://github.com/MichaelKreil/work-faster/commit/07a42d42f8ad92b98f86e18018712285ed07c307))
- warn that os.cpus() default is for CPU-bound work only ([922b1e3](https://github.com/MichaelKreil/work-faster/commit/922b1e3f8d85fdbfe21782c539dff8f7472ceeee))
- **fromValue:** note that null/undefined yields an empty stream ([70f6800](https://github.com/MichaelKreil/work-faster/commit/70f68006881aebcdfa242820116f9037d59edc16))
- **flatten:** label as shallow ([88ec7db](https://github.com/MichaelKreil/work-faster/commit/88ec7db70a87d28cca97ed3128fbf2e926032c0d))
- **readme:** note that forEachAsync default is for CPU-bound work ([adef864](https://github.com/MichaelKreil/work-faster/commit/adef8647af9e84d22f91784057faf7400a51fa8c))

### Tests

- gate coverage on minimum thresholds ([fb524c3](https://github.com/MichaelKreil/work-faster/commit/fb524c373ab1d415b4ca754e43fa1c8ed20257fd))
- **split:** cover MAX_BUFFER_SIZE carryover path ([49a060f](https://github.com/MichaelKreil/work-faster/commit/49a060fd872a1ff115fcbabce828ca9d40e1758a))
- add validation for maxParallel in forEachAsync and mapAsync functions ([76cef1c](https://github.com/MichaelKreil/work-faster/commit/76cef1c00ebfe004ac78e1cc34ff4e06f6539605))
- add comprehensive tests for WFWritable and WFTransform stream behaviors ([6be0c74](https://github.com/MichaelKreil/work-faster/commit/6be0c742ffbd0683205940eade91b2d0b6908bb1))

### Build System

- **deps-dev:** bump the npm group with 11 updates ([6a18a0a](https://github.com/MichaelKreil/work-faster/commit/6a18a0a76fcc15614ca7eaae83ed725f66b8a250))
- type-check tests via vitest globals ([49039f9](https://github.com/MichaelKreil/work-faster/commit/49039f9549d40935b4bfb527acc0cf0c2b053375))
- lock public surface with package.json exports ([366ad60](https://github.com/MichaelKreil/work-faster/commit/366ad6037772e4b5d41d1c4df59388e0fd6196e6))
- **deps-dev:** bump the npm group with 9 updates ([9899238](https://github.com/MichaelKreil/work-faster/commit/9899238e8654559922e2a6091cb497c48f06dc43))
- **deps:** bump the github-action group with 3 updates ([3b2c864](https://github.com/MichaelKreil/work-faster/commit/3b2c864aacb9cac1e997aa0ae4ebf6160dbb316f))

### CI/CD

- only fail npm audit on high or critical advisories ([de88f9f](https://github.com/MichaelKreil/work-faster/commit/de88f9fc034d6484394550abcf03608c88fc2da0))
- drop dead negative tags filter ([158c900](https://github.com/MichaelKreil/work-faster/commit/158c900c601e929ddd6740b20fac51186ac98944))

### Chores

- update npm-check-updates and vitest to latest versions ([4cfa848](https://github.com/MichaelKreil/work-faster/commit/4cfa8480cd7ab1290f4949f4f170aa8090df0e4f))
- add *.code-workspace to .gitignore ([9a126e7](https://github.com/MichaelKreil/work-faster/commit/9a126e71e5ffbd6bb5351c1c749627ce6078d308))
- ignore .DS_Store, drop stale eslint and mocks entries ([044abf7](https://github.com/MichaelKreil/work-faster/commit/044abf7a57d5cddb1ae5e705f5a76270a3d75a64))
- drop vestigial mock.test.ts exclude from vitest config ([23a6ca1](https://github.com/MichaelKreil/work-faster/commit/23a6ca15a59a6bd53ec746fac0584731b7031e61))
- update devDependencies to latest versions for improved stability and features ([16de706](https://github.com/MichaelKreil/work-faster/commit/16de706c5d6a8cb13915f0a6ab7321ce01f187ab))

### Styles

- re-flow long lines flagged by prettier ([a63b672](https://github.com/MichaelKreil/work-faster/commit/a63b672b33c3ecd5dbf304ae5737d8090cac429b))

## [2.5.7] - 2026-04-02

### Build System

- **deps:** bump codecov/codecov-action in the github-action group

### Chores

- remove unnecessary newline in CHANGELOG.md
- update devDependencies to latest versions
- add rootDir and types to compilerOptions in tsconfig.json

## [2.5.6] - 2026-03-01

### Chores

- update devDependencies to latest versions
