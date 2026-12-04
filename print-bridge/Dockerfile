FROM php:8.3-apache
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4-openssl-dev && docker-php-ext-install opcache curl && rm -rf /var/lib/apt/lists/*
RUN printf 'post_max_size=24M\nupload_max_filesize=24M\nmemory_limit=128M\nmax_execution_time=30\n' > /usr/local/etc/php/conf.d/print-bridge.ini && a2enmod rewrite headers
COPY print-bridge/apache.conf /etc/apache2/conf-available/print-bridge.conf
RUN a2enconf print-bridge
COPY print-bridge/index.php /var/www/html/index.php
RUN mkdir -p /var/lib/ss-cobrancas-print/jobs && chown -R www-data:www-data /var/lib/ss-cobrancas-print && chmod 700 /var/lib/ss-cobrancas-print/jobs
ENV PORT=10000
ENV PRINT_JOBS_DIR=/var/lib/ss-cobrancas-print/jobs
EXPOSE 10000
CMD ["bash","-lc","sed -i 's/Listen 80/Listen 10000/' /etc/apache2/ports.conf && sed -i 's/:80/:10000/g' /etc/apache2/sites-available/000-default.conf && apache2-foreground"]
