package com.robofleet.robosim.config;

import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class JavaScriptModuleConfig {

    // Tell the browser that .mjs files contain JavaScript modules.
    @Bean
    public WebServerFactoryCustomizer<TomcatServletWebServerFactory> moduleMimeType() {
        return factory -> factory.addContextCustomizers(
                context -> context.addMimeMapping("mjs", "text/javascript")
        );
    }
}