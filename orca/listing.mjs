// What Orca's directory shows of the plugin, besides its name and description.
// The images are in assets/listing/, taken in Orca. They can't be GIFs.
const image = (name, alt) => ({ path: `listing/${name}.png`, alt });

export const LISTING = {
  author: { name: 'the0807', url: 'https://github.com/the0807' },
  homepage: 'https://github.com/the0807/git-graph-plus#readme',
  cover: image('cover', 'Git Graph Plus: the commit graph of a repository in Orca'),
  screenshots: [
    { ...image('graph', 'The commit graph with branches, tags and pull requests, and the details of a commit below it'), caption: 'Commit graph and commit details', theme: 'dark' },
    { ...image('pipelines', 'The CI runs of the repository, with the jobs, steps and log of a failed one'), caption: 'CI pipelines with jobs, steps and logs', theme: 'dark' },
    { ...image('diff', 'A commit with one of its files open as a diff'), caption: 'Diffs with syntax highlighting', theme: 'dark' },
    { ...image('rebase', 'The interactive rebase view with an action for each commit'), caption: 'Interactive rebase', theme: 'dark' },
    { ...image('conflict', 'The merge dialog warning that two files would conflict'), caption: 'Conflicts shown before you merge', theme: 'dark' },
    { ...image('light', 'The commit graph in the light theme'), caption: 'Light theme', theme: 'light' },
  ],
};
