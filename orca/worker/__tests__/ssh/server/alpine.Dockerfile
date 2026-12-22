# busybox tools, and sh is ash.
FROM alpine:3
RUN apk add --no-cache openssh-server git git-lfs iproute2 \
  && ssh-keygen -A && adduser -D dev && passwd -u dev && mkdir -p /srv/repos
COPY key.pub /home/dev/.ssh/authorized_keys
COPY make-demo.sh /make-demo.sh
RUN chown -R dev:dev /home/dev /srv/repos && chmod 700 /home/dev/.ssh && chmod 600 /home/dev/.ssh/authorized_keys \
  && su dev -c 'sh /make-demo.sh'
CMD ["/usr/sbin/sshd", "-D", "-e"]
