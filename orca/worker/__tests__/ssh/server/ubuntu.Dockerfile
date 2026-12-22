# GNU tools, sh is dash, and a login shell that is not POSIX and prints
# something when it starts.
FROM ubuntu:24.04
RUN apt-get update -qq && apt-get install -y -qq openssh-server git git-lfs fish iproute2 >/dev/null \
  && mkdir -p /run/sshd /srv/repos && useradd -m -s /usr/bin/fish dev \
  && mkdir -p /home/dev/.config/fish && echo 'echo WELCOME' > /home/dev/.config/fish/config.fish
COPY key.pub /home/dev/.ssh/authorized_keys
COPY make-demo.sh /make-demo.sh
RUN chown -R dev:dev /home/dev /srv/repos && chmod 700 /home/dev/.ssh && chmod 600 /home/dev/.ssh/authorized_keys \
  && su -s /bin/sh dev -c 'sh /make-demo.sh'
CMD ["/usr/sbin/sshd", "-D", "-e"]
