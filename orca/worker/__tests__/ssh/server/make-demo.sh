# A small repository with a branch, a merge, a tag, a stash and a remote.
set -e
export HOME=/home/dev
git config --global user.name Dev
git config --global user.email dev@example.com
git config --global init.defaultBranch main
git init -q --bare /srv/repos/origin.git
git init -q /srv/repos/demo
cd /srv/repos/demo
save() { printf '%s\n' "$2" >> "$1"; git add "$1"; git commit -qm "$3"; }
save README.md 'Demo' 'first commit'
save notes.txt 'one' 'add notes'
git tag v1
git checkout -q -b feature
save feature.txt 'feature' 'add a feature'
git checkout -q main
save notes.txt 'two' 'more notes'
git merge -q --no-ff -m "Merge branch 'feature'" feature
git remote add origin /srv/repos/origin.git
git push -q -u origin main feature v1
printf 'three\n' >> notes.txt
git stash push -q -m 'unfinished notes'
