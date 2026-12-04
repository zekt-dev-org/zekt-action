# Create Release Script for Zekt Action
# Usage: .\create-release.ps1 [patch|minor|major]

param(
    [Parameter(Mandatory=$false)]
    [ValidateSet('patch', 'minor', 'major')]
    [string]$BumpType = 'patch'
)

# The version scheme (spec 187 § 3): vMAJOR.MINOR.PATCH, MINOR and PATCH 0-99, no leading zeros.
# --sort=-v:refname compares numerically, so v3.10.0 sorts above v3.9.0. Malformed tags (v, v.0.1, vv1.0.0) are skipped.
$versionPattern = '^v[1-9][0-9]*\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$'
$allTags = git tag --sort=-v:refname
$latestTag = $allTags | Where-Object { $_ -match $versionPattern } | Select-Object -First 1

if (-not $latestTag) {
    Write-Host "No tags found. Creating v2.0.1..."
    $newVersion = "v2.0.1"
} else {
    Write-Host "Latest tag: $latestTag"
    
    # Parse version (remove 'v' prefix)
    $version = $latestTag -replace '^v', ''
    $parts = $version -split '\.'
    $major = [int]$parts[0]
    $minor = [int]$parts[1]
    $patch = [int]$parts[2]
    
    # Increment based on type
    switch ($BumpType) {
        'major' {
            $major++
            $minor = 0
            $patch = 0
        }
        'minor' {
            $minor++
            $patch = 0
        }
        'patch' {
            $patch++
        }
    }
    
    if ($patch -gt 99) {
        Write-Host "PATCH would reach $patch; the scheme stops at 99. Release the next minor instead: .\create-release.ps1 minor" -ForegroundColor Red
        exit 1
    }
    if ($minor -gt 99) {
        Write-Host "MINOR would reach $minor; the scheme stops at 99. Release the next major instead: .\create-release.ps1 major" -ForegroundColor Red
        exit 1
    }

    $newVersion = "v$major.$minor.$patch"
}

if ($newVersion -notmatch $versionPattern) {
    Write-Host "$newVersion does not match the version scheme ($versionPattern)." -ForegroundColor Red
    exit 1
}

Write-Host "Creating new version: $newVersion" -ForegroundColor Green

# Confirm
$confirm = Read-Host "Continue? (y/n)"
if ($confirm -ne 'y') {
    Write-Host "Aborted." -ForegroundColor Yellow
    exit 0
}

# Create and push tag
Write-Host "Creating tag $newVersion..."
git tag $newVersion

if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to create tag. It might already exist." -ForegroundColor Red
    exit 1
}

Write-Host "Pushing tag to origin..."
git push origin $newVersion

# Update major version pointer (e.g., v2)
$majorVersion = "v$major"
Write-Host "Updating $majorVersion pointer..."
git tag -f $majorVersion
git push origin $majorVersion --force

Write-Host "`n✅ Release $newVersion created successfully!" -ForegroundColor Green
Write-Host "Users can now reference:" -ForegroundColor Cyan
Write-Host "  - zekt-dev-org/zekt-action@$newVersion (specific version)"
Write-Host "  - zekt-dev-org/zekt-action@$majorVersion (latest v$major.x.x)"
Write-Host "  - zekt-dev-org/zekt-action@main (development)"
