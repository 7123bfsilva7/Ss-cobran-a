FROM php:8.3-apache
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4-openssl-dev && docker-php-ext-install opcache curl && rm -rf /var/lib/apt/lists/*
RUN a2enmod rewrite headers
COPY print-bridge/apache.conf /etc/apache2/conf-available/print-bridge.conf
RUN a2enconf print-bridge
COPY print-bridge/index.php /var/www/html/index.php
RUN mkdir -p /var/www/html/jobs && chown -R www-data:www-data /var/www/html/jobs
ENV PORT=10000
EXPOSE 10000
CMD ["bash","-lc","sed -i 's/Listen 80/Listen 10000/' /etc/apache2/ports.conf && sed -i 's/:80/:10000/g' /etc/apache2/sites-available/000-default.conf && apache2-foreground"]
